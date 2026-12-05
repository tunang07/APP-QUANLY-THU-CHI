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
    // LUẬT BẢO VỆ PRIVACY MODE (Allowlist tuyệt đối):
    // Cấm gọi trực tiếp formatVND, .toLocaleString() hoặc Intl.NumberFormat trong UI,
    // bắt buộc mọi vị trí hiển thị tiền đều phải đi qua useMoney() hoặc <MoneyDisplay />!
    files: ['src/components/**/*.{ts,tsx}', 'src/features/**/*.{ts,tsx}'],
    ignores: ['src/components/shared/MoneyDisplay.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/lib/finance/formatVND',
              message:
                'Không import trực tiếp từ @/lib/finance/formatVND trong UI để tránh rò rỉ Privacy Mode! Hãy dùng useMoney() hoặc <MoneyDisplay />.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.property.name='toLocaleString']",
          message:
            'Cấm gọi .toLocaleString() trực tiếp trong UI để tránh lọt số tiền khi bật Privacy Mode! Hãy dùng useMoney() hoặc <MoneyDisplay />.',
        },
        {
          selector:
            "NewExpression[callee.object.name='Intl'][callee.property.name='NumberFormat']",
          message:
            'Cấm khởi tạo Intl.NumberFormat trực tiếp trong UI để tránh rò rỉ Privacy Mode! Hãy dùng useMoney() hoặc <MoneyDisplay />.',
        },
      ],
    },
  }
);
