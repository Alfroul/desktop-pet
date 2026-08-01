/**
 * ESLint 9 flat config — minimal, TS + React Hooks focused.
 *
 * Scope: type-checking TS/TSX in src/ shared/ server/ tests/.
 *   - @typescript-eslint recommended rules (parser = @typescript-eslint/parser)
 *   - react-hooks rules-of-hooks (error) + exhaustive-deps (warn)
 *   - no-console warn (allow warn/error)
 *   - unused-vars warn (allow _-prefixed)
 *
 * Ignored: dist/, dev.db*, *.log. node_modules is ignored by default in flat config.
 */
import parser from '@typescript-eslint/parser'
import tseslintPlugin from '@typescript-eslint/eslint-plugin'
import reactHooks from 'eslint-plugin-react-hooks'

export default [
  {
    ignores: ['dist/**', 'dev.db*', '*.log'],
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parser,
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      '@typescript-eslint': tseslintPlugin,
      'react-hooks': reactHooks,
    },
    rules: {
      ...tseslintPlugin.configs.recommended.rules,
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
]
