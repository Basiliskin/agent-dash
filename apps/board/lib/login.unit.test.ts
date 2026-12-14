import { describe, expect, it } from 'vitest';
import { LOGIN_PAGE, loginRedirect, loginUrl, safeNext, showsShell } from './login';

describe(safeNext.name, () => {
  it('keeps a path on the board, with its query and hash', () => {
    expect(safeNext('/cards/abc?tab=tasks#t2')).toBe('/cards/abc?tab=tasks#t2');
    expect(safeNext('/')).toBe('/');
  });

  it('goes to the Board for nothing, another site, or the login page itself', () => {
    expect(safeNext(null)).toBe('/');
    expect(safeNext(undefined)).toBe('/');
    expect(safeNext('')).toBe('/');
    expect(safeNext('cards')).toBe('/');
    expect(safeNext('https://evil.example/')).toBe('/');
    expect(safeNext('//evil.example/x')).toBe('/');
    expect(safeNext('/\\evil.example/x')).toBe('/');
    expect(safeNext('/\t/evil.example/x')).toBe('/');
    expect(safeNext('//[')).toBe('/');
    expect(safeNext('/login?next=/x')).toBe('/');
  });
});

describe(loginUrl.name, () => {
  it('names where to come back to', () => {
    expect(loginUrl('/cards/abc?tab=tasks')).toBe('/login?next=%2Fcards%2Fabc%3Ftab%3Dtasks');
    expect(loginUrl('//evil.example')).toBe('/login?next=%2F');
  });
});

describe(loginRedirect.name, () => {
  it('sends a 401 to the login page, set to come back', () => {
    expect(loginRedirect(401, { pathname: '/agents', search: '?a=1' })).toBe('/login?next=%2Fagents%3Fa%3D1');
  });

  it('stays put for any other answer, or on the login page already', () => {
    expect(loginRedirect(403, { pathname: '/agents', search: '' })).toBeUndefined();
    expect(loginRedirect(200, { pathname: '/agents', search: '' })).toBeUndefined();
    expect(loginRedirect(401, { pathname: LOGIN_PAGE, search: '?next=%2F' })).toBeUndefined();
  });
});

describe(showsShell.name, () => {
  it('shows the shell everywhere but the login page', () => {
    expect(showsShell('/')).toBe(true);
    expect(showsShell('/settings')).toBe(true);
    expect(showsShell(LOGIN_PAGE)).toBe(false);
  });
});
