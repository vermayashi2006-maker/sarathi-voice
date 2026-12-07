// Runs before every test file: point the app at the TEST database and set required secrets.
import 'dotenv/config';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/sarathi_test?schema=public';
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-test-access-secret-1234';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-test-refresh-secret-123';
// Tests never call the real Groq API.
process.env.GROQ_API_KEY = '';
process.env.GROQ_MODEL = '';
