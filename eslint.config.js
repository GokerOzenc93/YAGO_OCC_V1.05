import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // OpenCascade nesnelerinin (replicad `wrapped`, OCC sınıfları) tipi yoktur: geometri çekirdeği bu yüzden `any` kullanır.
      '@typescript-eslint/no-explicit-any': 'off',
      // `_ad`: bilerek kullanılmayan değer (nesneden alan ayıklama).
      '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_' }],
    },
  }
);
