/**
 * Convert a Laravel `{param}` / `{param?}` segment to a ZinTrust `:param` segment.
 * Linear scan: the previous regular expression backtracked on `{` runs.
 */
export const zinUri = (uri: string): string => {
  let result = '';
  let index = 0;
  while (index < uri.length) {
    const open = uri.indexOf('{', index);
    if (open < 0) return result + uri.slice(index);
    result += uri.slice(index, open);
    let cursor = open + 1;
    const nameStart = cursor;
    while (cursor < uri.length && uri[cursor] !== '?' && uri[cursor] !== '}') cursor += 1;
    const name = uri.slice(nameStart, cursor);
    if (uri[cursor] === '?') cursor += 1;
    if (name.length > 0 && uri[cursor] === '}') {
      result += `:${name}`;
      index = cursor + 1;
      continue;
    }
    result += uri.slice(open, cursor);
    index = cursor;
  }
  return result;
};

export const uriHasParameters = (uri: string): boolean =>
  zinUri(uri)
    .split('/')
    .some((segment) => segment.startsWith(':') && segment.length > 1);
