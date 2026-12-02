// Vercel serverless entry. `npm run build` bundles server.ts into
// build/server.cjs; vercel.json routes /api/* and /uploads/* here.
// libsql is imported here only so Vercel's file tracing ships it: the server
// loads it lazily (Turso), so plain-SQLite hosts never need it.
import 'libsql';
import server from '../build/server.cjs';

export default server.default;
