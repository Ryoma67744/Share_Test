import { createGateway } from './gateway.mjs';
// Supabase injects this privileged key only into the server environment.
// It is never retrieved by tooling or shipped to a browser.
Deno.serve(createGateway({
 baseUrl: Deno.env.get('SUPABASE_URL'),
 serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
}));
