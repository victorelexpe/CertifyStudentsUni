import next from 'eslint-config-next/core-web-vitals';
import typescript from 'eslint-config-next/typescript';

const config = [
  { ignores: ['.next/**', '.fabric/**', '.upm/**', 'chaincode/node_modules/**', 'next-env.d.ts'] },
  ...next,
  ...typescript,
  // Los logotipos son SVG propios: no hay nada que optimizar.
  { rules: { '@next/next/no-img-element': 'off' } },
  { files: ['chaincode/**/*.js'], rules: { '@typescript-eslint/no-require-imports': 'off' } },
];

export default config;
