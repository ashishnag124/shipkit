// Shared by the unit test of the JS secret cleaner and the integration test of set_secret.sh,
// so both implementations are held to the same behaviour. Values are obviously fake.
// `out` is the value that must be stored; `error: true` means the input must be refused.
export const SECRET_VECTORS = [
  { why: 'plain', name: 'RESEND_API_KEY', input: 'abc123DEF', out: 'abc123DEF' },
  { why: 'leading/trailing spaces', name: 'RESEND_API_KEY', input: '  abc123DEF \t', out: 'abc123DEF' },
  { why: 'trailing newline', name: 'RESEND_API_KEY', input: 'abc123DEF\n', out: 'abc123DEF' },
  { why: 'windows newline', name: 'RESEND_API_KEY', input: 'abc123DEF\r\n', out: 'abc123DEF' },
  { why: 'straight double quotes', name: 'RESEND_API_KEY', input: '"abc123DEF"', out: 'abc123DEF' },
  { why: 'straight single quotes', name: 'RESEND_API_KEY', input: "'abc123DEF'", out: 'abc123DEF' },
  { why: 'curly double quotes', name: 'RESEND_API_KEY', input: '“abc123DEF”', out: 'abc123DEF' },
  { why: 'curly single quotes', name: 'RESEND_API_KEY', input: '‘abc123DEF’', out: 'abc123DEF' },
  { why: 'NAME= prefix', name: 'RESEND_API_KEY', input: 'RESEND_API_KEY=abc123DEF', out: 'abc123DEF' },
  { why: 'NAME= prefix with quotes and spaces', name: 'RESEND_API_KEY', input: ' RESEND_API_KEY="abc123DEF" \n', out: 'abc123DEF' },
  { why: 'spaces inside quotes', name: 'RESEND_API_KEY', input: '" abc123DEF "', out: 'abc123DEF' },
  { why: 'path may contain spaces', name: 'ASC_KEY_PATH', input: '/Users/x/My Keys/AuthKey_ABC.p8', out: '/Users/x/My Keys/AuthKey_ABC.p8' },
  { why: 'shell metacharacters are stored literally', name: 'RESEND_API_KEY', input: '$(touch${IFS}pwned)`id`;x', out: '$(touch${IFS}pwned)`id`;x' },
  { why: 'empty', name: 'RESEND_API_KEY', input: '', error: true },
  { why: 'only whitespace', name: 'RESEND_API_KEY', input: ' \n\t ', error: true },
  { why: 'only quotes', name: 'RESEND_API_KEY', input: '""', error: true },
  { why: 'space in the middle', name: 'RESEND_API_KEY', input: 'abc 123', error: true },
  { why: 'single quote in the middle', name: 'RESEND_API_KEY', input: "abc'123", error: true },
];
