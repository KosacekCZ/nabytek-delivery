/** Links to a room: …/?room=ABCDE to play, with &screen for a big screen, and audience.html for phones. */
const link = (file: string, code: string, more = '') => {
  const url = new URL(file, location.href);
  url.search = `?room=${code}${more}`;
  url.hash = '';
  return url.href;
};
export const playLink = (code: string) => link('./', code);
export const screenLink = (code: string) => link('./', code, '&screen');
export const audienceLink = (code: string) => link('audience.html', code);
