# Models & ORM

ZinTrust features a powerful, zero-dependency ORM that provides a clean, ActiveRecord-like interface for interacting with your database.

## Table of Contents

- [Models \& ORM](#models--orm)
  - [Table of Contents](#table-of-contents)
  - [Interface Reference](#interface-reference)
  - [Defining Models](#defining-models)
    - [Reading Attributes](#reading-attributes)
    - [Safe Mass Assignment (fillable)](#safe-mass-assignment-fillable)
    - [Custom Methods](#custom-methods)
    - [Using Models in Controllers \& Services](#using-models-in-controllers--services)
  - [Multi-Database Support](#multi-database-support)
    - [Relationships](#relationships)
      - [Basic Relationships](#basic-relationships)
        - [HasOne](#hasone)
        - [HasMany](#hasmany)
        - [BelongsTo](#belongsto)
        - [BelongsToMany (Pivot Tables)](#belongstomany-pivot-tables)
      - [Loading Relationships](#loading-relationships)
        - [Lazy Loading](#lazy-loading)
        - [Eager Loading](#eager-loading)
        - [Constrained Eager Loading](#constrained-eager-loading)
        - [Relationship Counts](#relationship-counts)
      - [Advanced Relationships](#advanced-relationships)
  - [Persistence](#persistence)
  - [Multi-Database Support](#multi-database-support-1)
    - [Quick Example](#quick-example)
  - [Best Practices](#best-practices)
    - [1. Use Type-Safe Model Methods](#1-use-type-safe-model-methods)
    - [2. Leverage Relationships](#2-leverage-relationships)
    - [3. Use Scopes for Common Queries](#3-use-scopes-for-common-queries)
    - [4. Validate Before Saving](#4-validate-before-saving)
    - [5. Handle Timestamps Automatically](#5-handle-timestamps-automatically)
    - [6. Use Soft Deletes for Data Preservation](#6-use-soft-deletes-for-data-preservation)
    - [7. Document Your Models](#7-document-your-models)
    - [8. Test Model Methods](#8-test-model-methods)

## Interface Reference

```typescript
export interface IModel {
  fill(attributes: Record\<string, unknown>): IModel;
  setAttribute(key: string, value: unknown): IModel;
  getAttribute(key: string): unknown;
  getAttributes(): Record\<string, unknown>;
  save(): Promise\<boolean>;
  delete(): Promise\<boolean>;
  toJSON(): Record\<string, unknown>;
  isDirty(key?: string): boolean;
  getTable(): string;
  exists(): boolean;
  setExists(exists: boolean): void;
  hasOne(relatedModel: ModelStatic, foreignKey?: string): IRelationship;
  hasMany(relatedModel: ModelStatic, foreignKey?: string): IRelationship;
  belongsTo(relatedModel: ModelStatic, foreignKey?: string): IRelationship;
  belongsToMany(
    relatedModel: ModelStatic,
    throughTable?: string,
    foreignKey?: string,
    relatedKey?: string
  ): IRelationship;
}

export interface ModelConfig {
  table: string;
  fillable: string[];
  hidden: string[];
  timestamps: boolean;
  casts: Record\<string, string>;
  softDeletes?: boolean;
  accessors?: Record\<string, (value: unknown, attrs: Record\<string, unknown>) => unknown>;
  mutators?: Record\<string, (value: unknown, attrs: Record\<string, unknown>) => unknown>;
  scopes?: Record\<string, (builder: IQueryBuilder, ...args: unknown[]) => IQueryBuilder>;
  observers?: Array\<{
    saving?: (model: IModel) => void | Promise\<void>;
    saved?: (model: IModel) => void | Promise\<void>;
    creating?: (model: IModel) => void | Promise\<void>;
    created?: (model: IModel) => void | Promise\<void>;
    updating?: (model: IModel) => void | Promise\<void>;
    updated?: (model: IModel) => void | Promise\<void>;
    deleting?: (model: IModel) => void | Promise\<void>;
    deleted?: (model: IModel) => void | Promise\<void>;
  }>;
  connection?: string;
}
```

## Defining Models

Models are typically stored in the `app/Models` directory. You can generate a new model using the CLI:

```bash
zin add model User
```

A basic model looks like this:

```typescript
import { IModel, Model } from '@zintrust/core';

export const User = Model.define(
  {
    connection: 'default',
    table: 'users',
    fillable: ['name', 'email', 'password'],
    hidden: ['password'],
    timestamps: true,
    casts: {
      is_admin: 'boolean',
      metadata: 'json',
    },
  },
  {
    isAdmin(model: IModel) {
      return model.getAttribute('is_admin') === true;
    },
  }
);
```

### Primary Key Generation For Model-Owned IDs

If your model owns its identifier and you want ZinTrust to generate it before insert, prefer the built-in `primaryKey` config shortcut. ZinTrust will synthesize the matching observer during `Model.define(...)`.

```typescript
import { Model } from '@zintrust/core';

export const ApiKey = Model.define({
  table: 'api_keys',
  fillable: ['name', 'id'],
  hidden: [],
  timestamps: true,
  casts: {},
  primaryKey: {
    strategy: 'uuid',
  },
});
```

If you need to target a different attribute name, set `primaryKey.key`.

```typescript
primaryKey: {
  key: 'api_key_id',
  strategy: 'uuid',
}
```

If you want the same behavior without the config shortcut, or you need a fully custom generator, use the built-in `Model.primaryKey` helper instead of hand-writing a `creating` observer guard.

```typescript
import { Model } from '@zintrust/core';

export const ApiKey = Model.define({
  table: 'api_keys',
  fillable: ['name', 'id'],
  hidden: [],
  timestamps: true,
  casts: {},
  observers: [Model.primaryKey.uuid('id')],
});
```

The generated primary-key observer is prepended ahead of any explicit `observers`, so your own lifecycle hooks still run normally.

The built-in helper treats these values as missing before insert:

- `undefined`
- `null`
- `''`
- whitespace-only strings such as `'   '`

If an explicit id is already present, ZinTrust preserves it unchanged.

For custom strategies, use `Model.primaryKey.using(...)` and reuse the shared predicate via `Model.primaryKey.isMissing(...)`.

```typescript
observers: [
  Model.primaryKey.using({
    key: 'id',
    generate: () => `key_${crypto.randomUUID()}`,
  }),
];
```

### Reading Attributes

Hydrated model instances expose attribute values in three useful ways:

```typescript
const wallet = await Wallet.where('id', '=', walletId).first();

if (!wallet) {
  return null;
}

wallet.amount;
wallet.getAttribute('amount');
wallet.getAttributes().amount;
```

Use them intentionally:

- `wallet.amount`: direct property read on the hydrated model. This is the most ergonomic option in controllers and services and it returns the same accessor-aware value surface as `getAttribute(...)`.
- `wallet.getAttribute('amount')`: explicit accessor-aware read. Prefer this when you want the ORM boundary to stay obvious inside reusable helpers, generic utilities, or shared model logic.
- `wallet.getAttributes().amount`: raw stored attribute value. This bypasses accessors and is useful when you need the persisted value for debugging, diffing, or low-level persistence work.

Example with an accessor-backed value:

```typescript
const Wallet = Model.define({
  table: 'wallets',
  fillable: ['amount_cents'],
  hidden: [],
  timestamps: false,
  casts: {},
  accessors: {
    amount_cents: (value) => Number(value) / 100,
  },
});

const wallet = Wallet.hydrate({ amount_cents: 1250 });

wallet.amount_cents; // 12.5
wallet.getAttribute('amount_cents'); // 12.5
wallet.getAttributes().amount_cents; // 1250

const sameWallet = Wallet.hydrate(wallet);

sameWallet === wallet; // true
```

`Model.hydrate(...)` treats plain records as raw stored attributes. If you pass an already hydrated model instance back into `hydrate(...)`, ZinTrust now returns that same instance unchanged instead of rebuilding model state from enumerable properties. This keeps accessor-backed reads, attached relations, dirty tracking, and save-capable mutability stable across helper boundaries.

### Safe Mass Assignment (fillable)

`fillable` is a **mass-assignment allow-list** used by `Model.create({...})`, `Model.make({...})`, `Model.new({...})`, and `model.fill({...})`.

- If `fillable` contains keys, only those keys are accepted.
- If `fillable` is an empty array (`[]`), **all keys are accepted**.

For scaffolds and real apps, prefer a strict `fillable` allow-list.

### Custom Methods

ZinTrust supports adding custom model methods via the second argument to `Model.define(...)`.

1. **Unbound method map** (existing pattern): methods receive the model instance as the first argument.

2. **Plan function** (new pattern): provide a factory `(model) => ({ ...methods })` that returns _bound_ methods.
   This is convenient for helpers built around `getAttribute(...)` / `setAttribute(...)`.

### Using Models in Controllers & Services

You can import models using **static imports** (at module level) or **dynamic imports** (in async functions):

```typescript
// ✅ Static import (preferred for top-level code)
import { User } from '@app/Models/User';

export const UserController = {
  async index(req, res) {
    const users = await User.all();
    res.json({ data: users });
  },
};
```

```typescript
// ✅ Dynamic import (preferred in async functions, error handlers)
async function fetchUser(id) {
  const { User } = await import('@app/Models/User');
  return await User.find(id);
}
```

Both patterns work. Choose based on your context: use static imports for cleaner module-level code, dynamic imports for conditional or error-handling paths.

## Multi-Database Support

ZinTrust supports multiple database connections. You can specify which connection a model should use by setting `connection` in `Model.define(...)`.

```typescript
import { Model } from '@zintrust/core';

export const ExternalUser = Model.define({
  connection: 'external_db',
  table: 'users',
  fillable: ['name', 'email'],
  hidden: [],
  timestamps: false,
  casts: {},
});
```

You can initialize connections in your application bootstrap:

````typescript
import { useDatabase } from '@zintrust/core';

useDatabase(
  {
    driver: 'mysql',
    host: 'remote-host',
    // ...
  },
  'external_db'
);

### Per-operation override

If you need to run a query against a different connection **without redefining the model**, use the chainable `Model.db(name)` override:

```ts
// Use the default model connection
await ExternalUser.query().where('is_active', true).get();

// Temporarily route this operation to a different connection
await ExternalUser.db('external_db').query().where('is_active', true).get();

// Works for creates too
await ExternalUser.db('external_db').create({ name: 'Jane', email: 'jane@example.com' });
````

````

## Querying

The ORM uses a fluent `QueryBuilder` to construct SQL queries safely. Full API reference and advanced examples (exists/anti-joins, multi-term joins, `groupBy`, `latestPer`, join-aware pagination) live in [Query Builder](./query-builder.md).

### Basic Queries

```typescript
// QueryBuilder returns plain rows (objects)
const rows = await User.query().get();

// For model instances, use the model helpers
const user = await User.find(1);

// Where clauses
const activeUsers = await User.query().where('is_active', true).where('age', '>', 18).get();

// Count records
const totalUsers = await User.query().count();
const activeCount = await User.where('is_active', true).count();
const joinedCount = await User.query().join('posts', 'users.id = posts.user_id').where('posts.published', true).count();
```

**Note:** `count()` returns the total number of matching records as a `number`. For paginated results, use `paginate()` which returns a `Paginator` object with a `total` property containing the count.

### Advanced query patterns (examples)

Prefer these structured APIs over raw SQL:

```typescript
// Latest message per conversation
const latest = await Message.query()
  .whereIn('thread_id', threadIds)
  .whereNull('deleted_for_all_at')
  .latestPer('thread_id', {
    orderBy: [
      ['created_at', 'DESC'],
      ['id', 'DESC'],
    ],
  })
  .get();

// Cursor history excluding viewer-hidden rows
const history = await Message.query()
  .where('thread_id', '=', threadId)
  .whereNotExists((sub) =>
    sub
      .from('message_user_states')
      .whereColumn('message_user_states.message_id', '=', 'messages.id')
      .where('user_id', '=', viewerId)
      .whereNotNull('hidden_at')
  )
  .orderBy('created_at', 'DESC')
  .limit(51)
  .get();

// Unread counts per thread
const unread = await Message.query()
  .select('thread_id', 'COUNT(*) AS total')
  .whereIn('thread_id', threadIds)
  .whereNull('read_at')
  .groupBy('thread_id')
  .get();

// Multi-term join (pinned rows)
const pinned = await MessageUserState.query()
  .join('messages', (on) =>
    on
      .on('messages.id', '=', 'message_user_states.message_id')
      .on('message_user_states.thread_id', '=', 'messages.thread_id')
  )
  .where('message_user_states.user_id', '=', viewerId)
  .whereNotNull('message_user_states.pinned_at')
  .get();

// FTS5 MATCH (SQLite / D1) — query string is bound, not concatenated
const hits = await MessageSearchDoc.whereMatch('body', '"hello" AND "world"')
  .limit(100)
  .get();
```

### Relationships

ZinTrust supports standard relationships: `HasOne`, `HasMany`, `BelongsTo`, and `BelongsToMany`, as well as advanced relationships like polymorphic relations and through relations.

#### Basic Relationships

##### HasOne

One-to-one relationship (e.g., User has one Profile):

```typescript
import { Profile } from '@app/Models/Profile';
import { IModel, Model } from '@zintrust/core';

export const User = Model.define(
  {
    table: 'users',
    fillable: ['name', 'email'],
    hidden: [],
    timestamps: true,
    casts: {},
  },
  {
    profile(model: IModel) {
      return model.hasOne(Profile);
    },
  }
);
```

##### HasMany

One-to-many relationship (e.g., User has many Posts):

```typescript
import { Post } from '@app/Models/Post';
import { IModel, Model } from '@zintrust/core';

export const User = Model.define(
  {
    table: 'users',
    fillable: ['name', 'email'],
    hidden: [],
    timestamps: true,
    casts: {},
  },
  {
    posts(model: IModel) {
      return model.hasMany(Post);
    },
  }
);
```

##### BelongsTo

Inverse of HasOne/HasMany (e.g., Post belongs to User):

```typescript
import { User } from '@app/Models/User';
import { IModel, Model } from '@zintrust/core';

export const Post = Model.define(
  {
    table: 'posts',
    fillable: ['title', 'content', 'user_id'],
    hidden: [],
    timestamps: true,
    casts: {},
  },
  {
    user(model: IModel) {
      return model.belongsTo(User);
    },
  }
);
```

##### BelongsToMany (Pivot Tables)

Many-to-many relationship (e.g., Post has many Tags, Tag has many Posts):

```typescript
import { Tag } from '@app/Models/Tag';
import { IModel, Model } from '@zintrust/core';

export const Post = Model.define(
  {
    table: 'posts',
    fillable: ['title', 'content'],
    hidden: [],
    timestamps: true,
    casts: {},
  },
  {
    tags(model: IModel) {
      return model.belongsToMany(Tag);
    },
  }
);
```

By default, ZinTrust will look for a pivot table named by joining the two table names in alphabetical order (e.g., `posts_tags`).

#### Loading Relationships

##### Lazy Loading

Load relationships after fetching the model:

```typescript
const user = await User.find(1);
await User.query().load([user], 'posts');
const posts = user.getAttribute('posts') as IModel[];
```

##### Eager Loading

Load relationships with the initial query to avoid N+1 problems:

```typescript
const users = await User.query().with('posts').get<IModel>();

// Each user will have posts loaded
users.forEach((user) => {
  const posts = user.getAttribute('posts') as IModel[];
  Logger.info(`${user.getAttribute('name')} has ${posts.length} posts`);
});
```

Three equivalent signatures are available for eager loading multiple relations:

```typescript
// Array shorthand — starts a fresh query with all relations eager-loaded
const users = await User.with(['posts', 'comments']).get<IModel>();

// Chained — useful when mixing with other query builder methods
const users = await User.query().with('posts').with('comments').get<IModel>();

// Constraints object — apply per-relation query constraints inline
const users = await User.query()
  .with({ posts: (q) => q.where('status', 'published'), comments: (q) => q.limit(5) })
  .get<IModel>();
```

Eager-loaded relations now follow the same null-or-empty semantics as the lazy `relation.get(instance)` path across supported relation types, including `belongsTo`, `belongsToMany`, polymorphic relations, and through relations. Single-row model reads such as `first()` and `firstOrFail()` also preserve the same hydrated model behavior as `get()` and `paginate()`.

##### Constrained Eager Loading

Apply filters when eager loading:

```typescript
const users = await User.query()
  .with('posts', (query) => {
    query.where('status', 'published').orderBy('created_at', 'desc').limit(5);
  })
  .get<IModel>();
```

##### Relationship Counts

Count related records without loading them:

```typescript
const users = await User.query().withCount('posts').get<IModel>();

users.forEach((user) => {
  const postCount = user.getAttribute('posts_count');
  Logger.info(`${user.getAttribute('name')} has ${postCount} posts`);
});
```

#### Advanced Relationships

For polymorphic relations (morphOne, morphMany, morphTo) and through relations (hasManyThrough, hasOneThrough), see the [Advanced ORM Relationships Guide](./orm-advanced-relationships.md).

## Persistence

```typescript
// Create
const user = await User.create({ name: 'John' });

// Build without persisting yet
const draftUser = User.make({ name: 'Draft' });
// Alias: User.new({ name: 'Draft' })

draftUser.setAttribute('email', 'draft@example.com');
await draftUser.save();

// Update
user.setAttribute('name', 'Jane');
await user.save();

// Delete
await user.delete();
```

`model.delete()` writes through the model's query builder, filtered by the primary key
(`primaryKey.key` or `id`). It is a no-op returning `false` when the model is not persisted or
its primary key is missing, so it can never issue an unfiltered table-wide delete. With
`softDeletes: true` it sets the delete-at column instead of removing the row; `restore()` clears
it and `forceDelete()` removes the row permanently.

## RETURNING with Models

The `.return()` method (see [Query Builder](./query-builder.md#returning-clause-insert--update--delete)) works seamlessly with model-backed queries to get back inserted/updated/deleted rows:

```typescript
// INSERT with RETURNING — get the generated ID immediately
const { rowCount, rows } = await User.query()
  .return('id')
  .insert({ email: 'x@y.com', name: 'New User' });

const newUserId = rows[0]?.id;

// UPDATE with RETURNING — confirm CAS and get updated values
const result = await User.query()
  .where('id', '=', userId)
  .where('version', '=', expectedVersion)
  .return(['id', 'version', 'updated_at'])
  .update({ name: 'Updated', version: expectedVersion + 1 });

if (result.rowCount === 0) {
  throw new Error('Optimistic lock failed');
}

// The updated row is in result.rows[0]

// DELETE with RETURNING — know what was deleted
const deleted = await User.query()
  .where('id', '=', userId)
  .return(['id', 'email'])
  .delete();

// deleted.rows contains the removed row(s)
```

### Integration with `Model.save()` (Proposed)

Future enhancement: `Model.save()` may accept a `returning` option to automatically refresh the model instance after save:

```typescript
// Proposed API (not yet implemented)
const user = await User.find(userId);
user.name = 'New Name';

// Auto-refresh with returned columns after UPDATE
await user.save({ returning: ['id', 'name', 'updated_at'] });

// user.getAttribute('updated_at') now has the database value
```

Until then, use the QueryBuilder pattern above with `user.query().return(...).update(user.getDirtyAttributes())`.

## Multi-Database Support

ZinTrust supports multiple simultaneous database connections, allowing you to:

- Route different models to different databases
- Separate read and write operations
- Implement sharding strategies
- Connect to external analytics or specialized databases

**See [docs/multi-database.md](multi-database.md) for complete documentation on:**

- Configuring multiple database connections
- Using models with specific connections
- QueryBuilder with different databases
- Controller patterns for multi-database operations
- Advanced patterns (sharding, read/write separation, cross-database transactions)
- Best practices and error handling

### Quick Example

```typescript
// Define model with specific connection
export const User = Model.define(
  {
    table: 'users',
    fillable: ['name', 'email'],
    connection: 'users_db', // Routes to users_db connection
  },
  {}
);

// Switch connection at runtime
const analyticsUsers = await User.db('analytics') // Temporarily use analytics database
  .where('created_at', '>', thirtyDaysAgo)
  .get();

// Default connection is used if not specified
const mainDbUsers = await User.all();
```

## Best Practices

### 1. Use Type-Safe Model Methods

```typescript
// ✅ Good - type-safe, readable
const user = await User.find(1);
const admins = await User.where('is_admin', '=', 1).get();

// ❌ Avoid - less type-safe
const user = await User.raw('SELECT * FROM users WHERE id = 1');
```

### 2. Leverage Relationships

```typescript
// ✅ Good - uses relationship loading
const user = await User.find(1);
const posts = user.getAttribute('posts') || [];

// ❌ Avoid - extra query
const user = await User.find(1);
const posts = await Post.where('user_id', '=', user.getAttribute('id')).get();
```

### 3. Use Scopes for Common Queries

```typescript
// ✅ Good - reusable scope
export const Post = Model.define(PostConfig, {
  scopes: {
    published: (builder: IQueryBuilder) => builder.where('is_published', '=', 1),
    recent: (builder: IQueryBuilder) => builder.where('created_at', '>=', thirtyDaysAgo),
  },
});

const recentPosts = await Post.scope('recent').scope('published').get();

// ❌ Avoid - repeating query logic
const recentPosts = await Post.where('is_published', '=', 1)
  .where('created_at', '>=', thirtyDaysAgo)
  .get();
```

### 4. Validate Before Saving

```typescript
// ✅ Good - validate before persistence
import { Validator, Schema } from '@zintrust/core';

const data = req.getBody();
const schema = Schema.create()
  .required('name')
  .string('name')
  .minLength('name', 1)
  .required('email')
  .email('email');

Validator.validate(data, schema);

const user = await User.create(data);

// ❌ Avoid - save invalid data
const user = await User.create(req.getBody());
```

### 5. Handle Timestamps Automatically

```typescript
// ✅ Good - let model manage timestamps
export const Post = Model.define(
  {
    table: 'posts',
    fillable: ['title', 'content'],
    timestamps: true, // Automatically manages created_at, updated_at
  },
  {}
);

// ❌ Avoid - manual timestamp management
const post = Post.make({ title: 'Test' });
post.setAttribute('created_at', new Date().toISOString());
post.setAttribute('updated_at', new Date().toISOString());
await post.save();
```

### 6. Use Soft Deletes for Data Preservation

```typescript
// ✅ Good - preserve deleted data
export const User = Model.define(
  {
    table: 'users',
    fillable: ['name', 'email'],
    softDeletes: true, // Adds deleted_at column
  },
  {}
);

await user.delete(); // Sets deleted_at, doesn't remove from DB
const allUsers = await User.all(); // Excludes soft-deleted
const allIncludingDeleted = await User.withTrashed().get();

// ❌ Avoid - permanent data loss
export const User = Model.define(
  {
    table: 'users',
    softDeletes: false,
  },
  {}
);
await user.delete(); // Permanently removes record
```

### 7. Document Your Models

````typescript
/**
 * User Model
 *
 * Stores application user accounts and authentication data.
 *
 * **Database**: postgresql (users_db connection)
 * **Table**: users
 * **Retention**: Indefinite (use soft-delete for privacy)
 *
 * **Relationships**:
 * - hasMany('Post'): User's published posts
 * - hasMany('Comment'): User's comments
 * - belongsToMany('Role'): User's assigned roles
 *
 * **Key Features**:
 * - Soft deletes (deleted_at column)
 * - Timestamps (created_at, updated_at)
 * - Hidden password field
 *
 * @example
 * ```typescript
 * const user = await User.find(1);
 * const posts = user.getAttribute('posts');
 * ```
 */
export const User = Model.define(
  {
    table: 'users',
    fillable: ['name', 'email', 'password'],
    hidden: ['password'],
    timestamps: true,
    softDeletes: true,
    connection: 'users_db',
  },
  {}
);
````

### 8. Test Model Methods

```typescript
import { describe, it, expect, beforeEach } from 'vitest';
import { User } from '@app/Models/User';
import { resetDatabase, useEnsureDbConnected } from '@zintrust/core';

describe('User Model', () => {
  beforeEach(async () => {
    await resetDatabase();
    const db = await useEnsureDbConnected();
    // Set up test fixtures
  });

  it('creates a user with valid data', async () => {
    const user = await User.create({ name: 'John', email: 'john@example.com' });

    expect(user.getAttribute('id')).toBeDefined();
    expect(user.getAttribute('name')).toBe('John');
  });

  it('soft-deletes user without removing data', async () => {
    const user = await User.create({ name: 'John', email: 'john@example.com' });
    const id = user.getAttribute('id');

    await user.delete();

    const found = await User.find(id);
    expect(found).toBeUndefined();

    const withTrashed = await User.withTrashed().find(id);
    expect(withTrashed?.getAttribute('id')).toBe(id);
  });
});
```

ZinTrust's ORM balances simplicity with power—use what you need, and scale as your application grows.
