const common = 'zh en ja ru hi de ko es fr'.split(' ');
const additional = 'am ar az bg bn ca cs da el et fa fi gu ha he hr hu id it ka kn lt lv ml mr ms my ne nl no pa pl pt ro si sk sl sr sv sw ta te th tl tr uk ur uz vi yo'.split(' ');
const english = new Intl.DisplayNames('en', { type: 'language' });

export const paperLanguages = [
  ['original', 'Original'],
  ...[...common, ...additional].map(code => {
    if (code === 'zh') return [code, '简体中文 · Chinese'];
    const display = english.of(code);
    const native = new Intl.DisplayNames(code, { type: 'language' }).of(code);
    return [code, native === display ? display : `${native} · ${display}`];
  }),
];
