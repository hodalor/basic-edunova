const memory = new Map();
const sets = new Map();

const redisClient = {
  status: 'ready',
  on: () => {},
  connect: async () => true,
  quit: async () => true,
  get: async (key) => memory.get(key) || null,
  set: async (key, value) => {
    memory.set(key, String(value));
    return 'OK';
  },
  del: async (...keys) => {
    const flattened = keys.flat();
    flattened.forEach((key) => {
      memory.delete(key);
      sets.delete(key);
    });
    return flattened.length;
  },
  sadd: async (key, value) => {
    const current = sets.get(key) || new Set();
    current.add(value);
    sets.set(key, current);
    return current.size;
  },
  srem: async (key, value) => {
    const current = sets.get(key);
    if (!current) {
      return 0;
    }
    current.delete(value);
    return 1;
  },
  expire: async () => 1,
  incr: async (key) => {
    const next = Number(memory.get(key) || 0) + 1;
    memory.set(key, String(next));
    return next;
  },
  ttl: async () => 300,
  keys: async (pattern) => {
    const prefix = String(pattern || '').replace('*', '');
    return Array.from(memory.keys()).filter((key) => key.startsWith(prefix));
  },
};

const connectRedis = async () => true;

module.exports = {
  redisClient,
  connectRedis,
};
