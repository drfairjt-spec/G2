// Vercel serverless entry. `npm run build` bundles server.ts into
// build/server.cjs; vercel.json routes /api/* and /uploads/* here.
import server from '../build/server.cjs';

export default server.default;
