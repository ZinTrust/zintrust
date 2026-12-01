interface UserFactoryData {
  id: number;
  name: string;
  email: string;
  password: string;
  email_verified_at: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

interface UserFactory {
  data: (data: Record<string, unknown>) => UserFactory;
  set: (key: string, value: unknown) => UserFactory;
  state: (name: string) => UserFactory;
  count: (n: number) => UserFactoryData[];
  getActiveState: () => { active: boolean; deleted_at: null };
  getInactiveState: () => { active: boolean };
  getDeletedState: () => { deleted_at: string };
  create: () => UserFactoryData;
}

let nextUserId = 1;

const makeUserData = (): Omit<UserFactoryData, 'deleted_at'> => {
  const id = nextUserId;
  nextUserId += 1;
  const now = new Date().toISOString();
  return {
    id,
    name: `User ${id}`,
    email: `user${id}@example.com`,
    password: 'password',
    email_verified_at: now,
    active: true,
    created_at: now,
    updated_at: now,
  };
};

let customData: Record<string, unknown> = {};
const customStates: Record<string, Record<string, unknown>> = {};

export const UserFactory = Object.freeze({
  data(data: Record<string, unknown>): UserFactory {
    customData = { ...data };
    return UserFactory;
  },

  set(key: string, value: unknown): UserFactory {
    customData[key] = value;
    return UserFactory;
  },

  state(name: string): UserFactory {
    customStates[name] = {};
    return UserFactory;
  },

  count(n: number): UserFactoryData[] {
    return Array.from({ length: n }, () => this.create());
  },

  getActiveState(): { active: boolean; deleted_at: null } {
    return { active: true, deleted_at: null };
  },

  getInactiveState(): { active: boolean } {
    return { active: false };
  },

  getDeletedState(): { deleted_at: string } {
    return { deleted_at: new Date().toISOString() };
  },

  create(): UserFactoryData {
    const base = makeUserData();
    return {
      ...base,
      ...customData,
      ...customStates,
    } as UserFactoryData;
  },
}) as UserFactory;
