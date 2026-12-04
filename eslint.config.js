import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: ['dist', 'node_modules'],
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
      parser: tseslint.parser,
    },
    plugins: {
      '@typescript-eslint': tseslint.plugin,
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // LUẬT BẢO VỆ PRIVACY MODE (P1-24):
    // Cấm gọi trực tiếp formatVND trong UI (src/components & src/features),
    // bắt buộc mọi vị trí hiển thị tiền đều phải đi qua useMoney() hoặc <MoneyDisplay />!
    files: ['src/components/**/*.{ts,tsx}', 'src/features/**/*.{ts,tsx}'],
    ignores: [
      'src/components/shared/MoneyDisplay.tsx',
      'src/components/shared/AmountDisplay.tsx',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/lib/finance/formatVND',
              importNames: ['formatVND'],
              message:
                'Không gọi formatVND() trực tiếp trong UI để tránh rò rỉ Privacy Mode! Hãy dùng useMoney() hoặc <MoneyDisplay />.',
            },
          ],
        },
      ],
    },
  }
);
