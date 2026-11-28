import { Request } from '@http/Request';
import { IncomingMessage } from '@node-singletons/http';
import { Socket } from '@node-singletons/net';
import { describe, expect, it, vi } from 'vitest';

const createRawRequest = (url?: string): IncomingMessage => {
  const req = new IncomingMessage(new Socket());
  req.url = url;
  req.headers = {};
  req.method = 'GET';
  return req;
};

describe('Request path/query hot-path behavior', () => {
  it('caches the path and invalidates it when middleware rewrites req.url', () => {
    const raw = createRawRequest('/users?id=1');
    const req = Request.create(raw);

    expect(req.getPath()).toBe('/users');
    expect(req.getPath()).toBe('/users');

    raw.url = '/posts?tag=a';
    expect(req.getPath()).toBe('/posts');

    raw.url = '/bare';
    expect(req.getPath()).toBe('/bare');

    raw.url = undefined;
    expect(req.getPath()).toBe('/');
  });

  it('preserves the legacy split("?")[0] semantics for fragments', () => {
    const req = Request.create(createRawRequest('/docs#section'));
    expect(req.getPath()).toBe('/docs#section');
  });

  it('does not construct a URL when the request has no query string', () => {
    const spy = vi.spyOn(globalThis, 'URL');
    try {
      const req = Request.create(createRawRequest('/users'));
      expect(req.getQuery()).toEqual({});
      expect(req.getPath()).toBe('/users');
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('still parses repeated query parameters when a query string exists', () => {
    const req = Request.create(createRawRequest('/users?tags=a&tags=b&id=1'));
    expect(req.getQueryParam('tags')).toEqual(['a', 'b']);
    expect(req.getQueryParam('id')).toBe('1');
    expect(req.getPath()).toBe('/users');
  });
});
