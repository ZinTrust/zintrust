import { ErrorFactory } from '@exceptions/ZintrustError';

export const RATE_LIMIT_CONSUME_SCRIPT = `
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local raw = redis.call('GET', KEYS[1])
local state = {count = 0, resetTime = now + tonumber(ARGV[1])}
if raw then
  local previous = cjson.decode(raw)
  if previous.resetTime > now then state = previous end
end
state.count = state.count + 1
local encoded = cjson.encode(state)
redis.call('PSETEX', KEYS[1], math.max(1, state.resetTime - now), encoded)
return encoded
`;

export const parseRateLimitState = (value: unknown): { count: number; resetTime: number } => {
  const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('count' in parsed) ||
    !('resetTime' in parsed) ||
    typeof parsed.count !== 'number' ||
    !Number.isSafeInteger(parsed.count) ||
    parsed.count < 1 ||
    typeof parsed.resetTime !== 'number' ||
    !Number.isFinite(parsed.resetTime)
  ) {
    throw ErrorFactory.createConnectionError('Invalid atomic rate-limit store response');
  }
  return { count: parsed.count, resetTime: parsed.resetTime };
};
