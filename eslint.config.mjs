import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'release/**',
      'tmp-verify/**',
      'node_modules/**',
      'build/**',
      'electron/translate/bergamot/**',
      'scripts/**',
      'test/**',
      '*.cjs',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      // Classic hooks rules only (new compiler/refs rules are too noisy for this codebase)
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      'no-unused-vars': 'off',
      'no-empty': ['warn', { allowEmptyCatch: true }],
      'prefer-const': 'warn',
      'no-useless-assignment': 'warn',
      'no-constant-binary-expression': 'warn',
      'no-case-declarations': 'warn',
      '@typescript-eslint/no-require-imports': 'warn',
    },
  },
  {
    // The main process has no types, so names that do not exist are caught here.
    files: ['electron/**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: Object.fromEntries(
        (
          'process Buffer console setTimeout clearTimeout setInterval clearInterval setImmediate queueMicrotask ' +
          'URL URLSearchParams AbortController AbortSignal Response Request Headers TextDecoder TextEncoder ' +
          'WebAssembly fetch performance Blob Element ShadowRoot InputEvent HTMLFormElement HTMLVideoElement structuredClone __dirname __filename window document location navigator ' +
          'MutationObserver Event KeyboardEvent HTMLInputElement getComputedStyle requestAnimationFrame'
        )
          .split(' ')
          .map((name) => [name, 'readonly']),
      ),
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' },
      ],
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-useless-assignment': 'off',
      'no-control-regex': 'off',
    },
  },
  {
    // Run in pages.
    files: ['electron/{translate,reader,hide}/*-script.js'],
    languageOptions: {
      globals: Object.fromEntries(
        'document window location Element HTMLInputElement getComputedStyle innerHeight setTimeout clearTimeout Node NodeFilter IntersectionObserver MutationObserver URL DOMParser Readability CSS innerWidth requestAnimationFrame cancelAnimationFrame'
          .split(' ')
          .map((name) => [name, 'readonly']),
      ),
    },
  },
  {
    // Touched only to fix something, never to tidy up.
    files: ['electron/{tor,passwords,privacy}/**/*.cjs'],
    rules: { '@typescript-eslint/no-unused-vars': 'off', 'no-empty': 'off' },
  },
  prettier,
);
