import { beforeEach } from 'vitest';

// Deterministic synthetic HMAC fixture for isolated unit/integration tests in clean CI environments
// where no local .env file exists. Production runtime continues to read strictly from env vars and
// fails closed when DEVICE_COMMAND_HMAC_SECRET is unset or empty.
const SYNTHETIC_TEST_HMAC = 'vitest-synthetic-hmac-fixture-32chars!';

if (process.env.NODE_ENV === 'test' && !process.env.DEVICE_COMMAND_HMAC_SECRET) {
  process.env.DEVICE_COMMAND_HMAC_SECRET = SYNTHETIC_TEST_HMAC;
}

beforeEach(() => {
  if (process.env.NODE_ENV === 'test' && !process.env.DEVICE_COMMAND_HMAC_SECRET) {
    process.env.DEVICE_COMMAND_HMAC_SECRET = SYNTHETIC_TEST_HMAC;
  }
});
