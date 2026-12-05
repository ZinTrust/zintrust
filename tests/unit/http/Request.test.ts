import { Request } from '@http/Request';
import { IncomingMessage } from '@node-singletons/http';
import { Socket } from '@node-singletons/net';
import { describe, expect, it } from 'vitest';

describe('Request', () => {
  const createMockRequest = (
    options: {
      url?: string;
      method?: string;
      headers?: Record<string, string>;
    } = {}
  ): IncomingMessage => {
    const socket = new Socket();
    const req = new IncomingMessage(socket);

    if ('url' in options) {
      req.url = options.url;
    } else {
      req.url = '/';
    }

    if ('method' in options) {
      req.method = options.method;
    } else {
      req.method = 'GET';
    }

    // Simulate Node.js behavior of lowercasing headers
    const headers: Record<string, string> = {};
    if (options.headers) {
      for (const [key, value] of Object.entries(options.headers)) {
        headers[key.toLowerCase()] = value;
      }
    }
    req.headers = headers;

    return req;
  };

  it('should get method', () => {
    const req = Request.create(createMockRequest({ method: 'POST' }));
    expect(req.getMethod()).toBe('POST');
  });

  it('should default method to GET when missing', () => {
    const req = Request.create(createMockRequest({ method: undefined }));
    expect(req.getMethod()).toBe('GET');
  });

  it('should get path', () => {
    const req = Request.create(createMockRequest({ url: '/users?id=1' }));
    expect(req.getPath()).toBe('/users');
  });

  it('should default path to / when url missing', () => {
    const req = Request.create(createMockRequest({ url: undefined }));
    expect(req.getPath()).toBe('/');
  });

  it('should get headers', () => {
    const req = Request.create(
      createMockRequest({ headers: { 'content-type': 'application/json' } })
    );
    expect(req.getHeaders()).toEqual({ 'content-type': 'application/json' });
    expect(req.headers).toEqual({ 'content-type': 'application/json' });
  });

  it('should get specific header', () => {
    const req = Request.create(
      createMockRequest({ headers: { 'Content-Type': 'application/json' } })
    );
    expect(req.getHeader('content-type')).toBe('application/json');
    expect(req.header('content-type')).toBe('application/json');
  });

  it('should parse query parameters', () => {
    const req = Request.create(createMockRequest({ url: '/users?id=1&tags=a&tags=b' }));
    expect(req.getQueryParam('id')).toBe('1');
    expect(req.getQueryParam('tags')).toEqual(['a', 'b']);
  });

  it('should return query object', () => {
    const req = Request.create(createMockRequest({ url: '/users?id=1' }));
    expect(req.getQuery()).toEqual({ id: '1' });
  });

  it('should accumulate repeated query parameters into an array', () => {
    const req = Request.create(createMockRequest({ url: '/users?tags=a&tags=b&tags=c' }));
    expect(req.getQueryParam('tags')).toEqual(['a', 'b', 'c']);
  });

  it('should manage route parameters', () => {
    const req = Request.create(createMockRequest());
    req.setParams({ id: '123' });
    expect(req.getParams()).toEqual({ id: '123' });
    expect(req.getParam('id')).toBe('123');
  });

  it('should manage body', () => {
    const req = Request.create(createMockRequest());
    const body = { foo: 'bar' };
    req.setBody(body);
    expect(req.getBody()).toBe(body);
  });

  it('should check if request is JSON', () => {
    const jsonReq = Request.create(
      createMockRequest({ headers: { 'content-type': 'application/json' } })
    );
    expect(jsonReq.isJson()).toBe(true);

    const htmlReq = Request.create(createMockRequest({ headers: { 'content-type': 'text/html' } }));
    expect(htmlReq.isJson()).toBe(false);
  });

  it('should get raw request', () => {
    const rawReq = createMockRequest();
    const req = Request.create(rawReq);
    expect(req.getRaw()).toBe(rawReq);

    // Test that getRaw returns the exact same instance
    const rawAgain = req.getRaw();
    expect(rawAgain).toBe(rawReq);
  });

  it('should get raw request from file helpers', () => {
    const rawReq = createMockRequest({
      headers: { 'content-type': 'multipart/form-data' },
    });
    const req = Request.create(rawReq);

    // Access file property to trigger file helpers creation
    req.file('test');

    // The getRaw method should be accessible through the file helpers
    expect(req.getRaw()).toBe(rawReq);
  });

  describe('data helpers', () => {
    it('should merge data with precedence: body > params > query', () => {
      const req = Request.create(createMockRequest({ url: '/users?query=value' }));
      req.setParams({ param: 'value' });
      req.setBody({ body: 'value' });

      const data = req.data();
      expect(data).toEqual({
        query: 'value',
        param: 'value',
        body: 'value',
      });
    });

    it('should select a single value or a subset from merged request data', () => {
      const req = Request.create(createMockRequest({ url: '/plans/123?source=web' }));
      req.setParams({ test: '123' });
      req.setBody({ status: 'draft' });

      const value: unknown = req.data('test');
      const selected: Record<'test' | 'status', unknown> = req.data(['test', 'status']);
      const all: Record<string, unknown> = req.data();

      expect(value).toBe('123');
      expect(selected).toEqual({ test: '123', status: 'draft' });
      expect(req.data('missing')).toBeUndefined();
      expect(req.data('toString')).toBeUndefined();
      expect(all).toEqual({ source: 'web', test: '123', status: 'draft' });
    });

    it('should apply the same precedence to selectors', () => {
      const req = Request.create(createMockRequest({ url: '/?k=query&routeOnly=query' }));
      req.setParams({ k: 'route', routeOnly: 'route' });
      req.setBody({ k: 'body' });

      expect(req.data('k')).toBe('body');
      expect(req.data(['k'])).toEqual({ k: 'body' });
      expect(req.data('routeOnly')).toBe('route');
      expect(req.data(['routeOnly'])).toEqual({ routeOnly: 'route' });
    });

    it('should include missing array keys with an undefined value', () => {
      const req = Request.create(createMockRequest({ url: '/?present=1' }));
      const selected = req.data(['present', 'absent']);

      expect(selected).toEqual({ present: '1', absent: undefined });
      expect(Object.hasOwn(selected, 'absent')).toBe(true);
    });

    it('should keep the last value for duplicate selector keys', () => {
      const req = Request.create(createMockRequest({ url: '/?a=1&b=2' }));
      expect(req.data(['a', 'b', 'a'])).toEqual({ a: '1', b: '2' });
    });

    it('should return an empty object for an empty selector', () => {
      const req = Request.create(createMockRequest({ url: '/?a=1' }));
      expect(req.data([])).toEqual({});
    });

    it('should not resolve prototype keys from selectors', () => {
      const req = Request.create(createMockRequest());

      expect(req.data('toString')).toBeUndefined();
      expect(req.data('__proto__')).toBeUndefined();
      expect(req.data('constructor')).toBeUndefined();
      expect(req.data(['__proto__', 'constructor'])).toEqual({
        ['__proto__']: undefined,
        constructor: undefined,
      });
    });

    it('should throw a clear error for an invalid selector', () => {
      const req = Request.create(createMockRequest());
      expect(() => req.data(null as unknown as string)).toThrow(
        'req.data() selector must be a string or an array of strings'
      );
      expect(() => req.data([null] as unknown as string[])).toThrow(
        'req.data() selector must be a string or an array of strings'
      );
    });

    it('should exclude non-object bodies and non-data sources from data()', () => {
      const req = Request.create(createMockRequest({ url: '/?enabled=true&tags=a&tags=b' }));
      req.context.trace = 'abc';
      req.validated = { body: { validatedOnly: 1 } };
      req.setBody([1, 2, 3]);

      expect(req.getBody()).toEqual([1, 2, 3]);
      expect(req.data()).toEqual({ enabled: 'true', tags: ['a', 'b'] });
      expect(req.data('validatedOnly')).toBeUndefined();
      expect(req.data('trace')).toBeUndefined();
    });

    it('should exclude byte payloads from merged request data', () => {
      const req = Request.create(createMockRequest());
      const bytes = new Uint8Array([1, 2, 3]);
      req.setBody(bytes);

      expect(req.getBody()).toBe(bytes);
      expect(req.data()).toEqual({});
    });

    it('should cache data result', () => {
      const req = Request.create(createMockRequest());
      req.setParams({ id: '123' });

      const data1 = req.data();
      const data2 = req.data();
      expect(data1).toBe(data2); // Same reference (cached)
    });

    it('should invalidate the cache through setParams and setBody', () => {
      const req = Request.create(createMockRequest({ url: '/?a=query' }));
      expect(req.data('a')).toBe('query');

      req.setParams({ a: 'route' });
      expect(req.data('a')).toBe('route');

      req.setBody({ a: 'body' });
      expect(req.data('a')).toBe('body');
    });

    it('should require setBody rather than direct body assignment to refresh the cache', () => {
      const req = Request.create(createMockRequest());
      req.setBody({ a: 'old' });
      expect(req.data('a')).toBe('old');

      req.body = { a: 'assigned' };
      expect(req.getBody()).toEqual({ a: 'old' });
      expect(req.data('a')).toBe('old');

      req.setBody({ a: 'new' });
      expect(req.data('a')).toBe('new');
    });

    it('should not refresh stale data on in-place params mutation', () => {
      const req = Request.create(createMockRequest());
      req.params.id = 'old';
      expect(req.data('id')).toBe('old');

      req.params.id = 'new';
      expect(req.data('id')).toBe('old');

      req.setParams({ id: 'old' });
      expect(req.data('id')).toBe('old');

      req.params = { id: 'assigned' };
      expect(req.data('id')).toBe('old');
      expect(req.getParam('id')).toBe('old');

      req.setParams({ ...req.params, id: 'new' });
      expect(req.data('id')).toBe('new');
      expect(req.getParam('id')).toBe('new');
    });

    it('should not depend on the this binding for get()', () => {
      const req = Request.create(createMockRequest({ url: '/?x=1' }));
      const { get } = req;

      expect(get('x')).toBe('1');
    });

    it('should preserve falsy values while defaulting nullish ones in get()', () => {
      const req = Request.create(createMockRequest());
      req.setBody({ zero: 0, no: false, empty: '', nil: null });

      expect(req.get('zero', 9)).toBe(0);
      expect(req.get('no', true)).toBe(false);
      expect(req.get('empty', 'fallback')).toBe('');
      expect(req.get('nil', 'fallback')).toBe('fallback');
      expect(req.data('nil')).toBeNull();
    });

    it('should get typed value with default', () => {
      const req = Request.create(createMockRequest());
      req.setParams({ count: '42' });

      expect(req.get('count')).toBe('42');
      expect(req.get('missing', 'default')).toBe('default');
      expect(Number(req.get<number>('count'))).toBe(42);
      expect(req.get<number>('missing', 0)).toBe(0);
    });

    it('should handle empty data gracefully', () => {
      const req = Request.create(createMockRequest());
      const data = req.data();
      expect(data).toEqual({});
      expect(req.get('missing', 'fallback')).toBe('fallback');
    });

    it('should work with a minimal, runtime-neutral request shape', () => {
      const raw = { url: '/?source=web', method: 'GET', headers: {} } as unknown as IncomingMessage;
      const req = Request.create(raw);
      req.setParams({ id: '42' });
      req.setBody({ status: 'draft' });

      expect(req.data()).toEqual({ source: 'web', id: '42', status: 'draft' });
      expect(req.data(['id', 'status'])).toEqual({ id: '42', status: 'draft' });
    });
  });
});
