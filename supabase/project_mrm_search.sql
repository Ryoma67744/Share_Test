-- ===========================================================================
-- MRM condition -> projects, for the MRM management "測定PJ" lookup.
-- Apply after mrm_library.sql and share_locks.sql. Idempotent; no data writes.
-- Existing name-search RPCs in project_compound_search.sql remain unchanged.
--
-- Compare complete, finite Precursor/Product/CE/CV tuples from ONE MSI layer.
-- Known equal polarity confirms a match. Missing/unrecognised polarity on
-- either side produces a separately labelled candidate, never a confirmed
-- wildcard. Known opposite polarity is excluded. Names and Memo are display
-- metadata only; no rounding, tolerance or name-derived polarity is used.
-- ===========================================================================

-- Metadata can contain JSON numbers, numeric strings or malformed old values.
-- Keep conversion inside this function: a WHERE guard alone cannot guarantee
-- that the planner evaluates a regular expression before a numeric cast.
create or replace function public._mrm_search_numeric(_value jsonb)
returns numeric
language plpgsql immutable parallel safe set search_path = pg_catalog
as $$
declare
    v_text text;
begin
    if _value is null or jsonb_typeof(_value) not in ('number', 'string') then
        return null;
    end if;
    -- Match ECMAScript String.trim() in the offline adapter, including NBSP
    -- and BOM. A locale-dependent POSIX space class accepts a different set.
    v_text := btrim(_value #>> '{}',
        U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF');
    if v_text is null or v_text !~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$' then
        return null;
    end if;
    begin
        return v_text::numeric;
    exception when invalid_text_representation or numeric_value_out_of_range then
        return null;
    end;
end
$$;
revoke all on function public._mrm_search_numeric(jsonb) from public, anon, authenticated;

create or replace function public._mrm_search_polarity(_value text)
returns text
language sql immutable parallel safe set search_path = pg_catalog
as $$
    -- Use the same explicit String.trim() character set as the numeric parser.
    select case lower(btrim(_value,
        U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
        when '+' then '+' when 'pos' then '+' when 'positive' then '+'
        when '-' then '-' when 'neg' then '-' when 'negative' then '-'
        else null
    end;
$$;
revoke all on function public._mrm_search_polarity(text) from public, anon, authenticated;

-- Internal core has no password argument. API roles cannot execute it; the
-- master-gated wrapper below supplies its privileges. Administrators can use
-- this read-only core to validate deployment without handling user passwords.
create or replace function public._search_projects_by_mrm_core(
    _compound_id     uuid,
    _transition_id   uuid default null,
    _include_private boolean default true
) returns jsonb
language plpgsql stable security invoker set search_path = public, extensions
as $$
declare
    v_polarity text;
    v_doc jsonb;
begin
    select public._mrm_search_polarity(c.polarity) into v_polarity
      from public.mrm_compounds c where c.id = _compound_id;
    if not found then
        raise exception 'MRM compound not found' using errcode = '22023';
    end if;
    if _transition_id is not null and not exists (
        select 1 from public.mrm_transitions t
         where t.id = _transition_id and t.compound_id = _compound_id
    ) then
        raise exception 'MRM transition does not belong to the requested compound' using errcode = '22023';
    end if;

    with targets as materialized (
        select t.id,
               public._mrm_search_numeric(to_jsonb(t.precursor)) as precursor,
               public._mrm_search_numeric(to_jsonb(t.product)) as product,
               public._mrm_search_numeric(to_jsonb(t.ce)) as ce,
               public._mrm_search_numeric(to_jsonb(t.cv)) as cv
          from public.mrm_transitions t
         where t.compound_id = _compound_id
           and (_transition_id is null or t.id = _transition_id)
    ), eligible as materialized (
        select * from targets
         where precursor is not null and product is not null and ce is not null and cv is not null
    ), incomplete as (
        select id from targets
         where precursor is null or product is null or ce is null or cv is null
    ), raw_layers as materialized (
        select p.id as project_id, p.slug, p.display_name, p.is_public, e.key as layer_key,
               case when jsonb_typeof(e.value) = 'object'
                          and jsonb_typeof(e.value->'compoundMeta') = 'object'
                    then e.value->'compoundMeta' else '{}'::jsonb end as meta
          from public.projects p
          join public.sections s on s.project_id = p.id
          cross join lateral jsonb_each(
              case when jsonb_typeof(s.storage_paths->'msiSeries') = 'object'
                   then s.storage_paths->'msiSeries' else '{}'::jsonb end
          ) as e(key, value)
         where (coalesce(_include_private, true) or p.is_public is true)
           and e.key ~ '^MSI_'
    ), measured as materialized (
        -- Materialize all parsed fields once per layer, rather than reparsing
        -- metadata for each registered condition. Missing polarity is retained.
        select r.project_id, r.slug, r.display_name, r.is_public,
               coalesce(
                   case when jsonb_typeof(r.meta->'name') = 'string' then nullif(btrim(r.meta->>'name'), '') end,
                   case when jsonb_typeof(r.meta->'base') = 'string' then nullif(btrim(r.meta->>'base'), '') end,
                   nullif(regexp_replace(r.layer_key, '^MSI_', ''), ''), r.layer_key
               ) as cname,
               public._mrm_search_numeric(r.meta->'precursor') as precursor,
               public._mrm_search_numeric(r.meta->'product') as product,
               public._mrm_search_numeric(r.meta->'ce') as ce,
               public._mrm_search_numeric(r.meta->'cv') as cv,
               public._mrm_search_polarity(r.meta->>'polarity') as polarity
          from raw_layers r
    ), matches as materialized (
        select m.project_id, m.slug, m.display_name, m.is_public, m.cname, t.id as transition_id,
               (v_polarity is not null and m.polarity is not null) as confirmed
          from measured m
          join eligible t on m.precursor = t.precursor and m.product = t.product
                         and m.ce = t.ce and m.cv = t.cv
         where v_polarity is null or m.polarity is null or v_polarity = m.polarity
    ), evidence as (
        select m.* from matches m
         where m.confirmed or not exists (
             -- Once a project/condition is confirmed, another layer without
             -- polarity does not make that same project/condition uncertain.
             select 1 from matches known
              where known.confirmed and known.project_id = m.project_id
                and known.transition_id = m.transition_id
         )
    ), grouped as (
        select e.confirmed, e.project_id, e.display_name, e.slug,
               jsonb_build_object(
                   'slug', e.slug,
                   'display_name', e.display_name,
                   'is_public', e.is_public,
                   'compounds', jsonb_agg(distinct e.cname order by e.cname),
                   'matched_transition_ids', jsonb_agg(distinct e.transition_id order by e.transition_id)
               ) as obj
          from evidence e
         group by e.confirmed, e.project_id, e.slug, e.display_name, e.is_public
    )
    select jsonb_build_object(
        'query_status', case when not exists (select 1 from eligible) then 'incomplete'
                             when exists (select 1 from incomplete) then 'partial'
                             else 'complete' end,
        'queried_transition_ids', coalesce((select jsonb_agg(id order by id) from eligible), '[]'::jsonb),
        'incomplete_transition_ids', coalesce((select jsonb_agg(id order by id) from incomplete), '[]'::jsonb),
        -- Count identifiable MSI layers whose four numerical values could not
        -- be compared. Malformed outer containers have no identifiable layers.
        'skipped_measured_layers', (select count(*) from measured
                                    where precursor is null or product is null or ce is null or cv is null),
        'projects', coalesce((select jsonb_agg(obj order by display_name, slug, project_id)
                               from grouped where confirmed), '[]'::jsonb),
        'unconfirmed_projects', coalesce((select jsonb_agg(obj order by display_name, slug, project_id)
                                           from grouped where not confirmed), '[]'::jsonb)
    ) into v_doc;
    return v_doc;
end
$$;
revoke all on function public._search_projects_by_mrm_core(uuid, uuid, boolean) from public, anon, authenticated;

create or replace function public.search_projects_by_mrm_master(
    _master_pw       text,
    _compound_id     uuid,
    _transition_id   uuid default null,
    _include_private boolean default true
) returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
begin
    -- Authenticate before target-ID checks, including when the verifier returns
    -- NULL: bad credentials must not reveal whether a compound/transition exists.
    if public._verify_master_pw(_master_pw) is not true then
        raise exception 'unauthorized' using errcode = '28000';
    end if;
    return public._search_projects_by_mrm_core(_compound_id, _transition_id, _include_private);
end
$$;
revoke all on function public.search_projects_by_mrm_master(text, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.search_projects_by_mrm_master(text, uuid, uuid, boolean) to anon, authenticated;

-- Optional teardown:
-- drop function if exists public.search_projects_by_mrm_master(text, uuid, uuid, boolean);
-- drop function if exists public._search_projects_by_mrm_core(uuid, uuid, boolean);
-- drop function if exists public._mrm_search_polarity(text);
-- drop function if exists public._mrm_search_numeric(jsonb);
