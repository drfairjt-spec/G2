import dotenv from 'dotenv';

// Imported first by every module that reads process.env at load time (db.ts,
// auth.ts) and by the entry points. Imports are evaluated before the importing
// module's own code, so calling dotenv.config() inside server.ts was too late:
// DB_PATH and AUTH_SECRET from .env were silently ignored.
dotenv.config();
