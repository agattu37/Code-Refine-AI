import tseslint from 'typescript-eslint';

export default [
    // Ignore generated files and dependencies
    {
        ignores: [
            'node_modules/**',
            'dist/**',
            'out/**',
            '.vscode-test/**',
            'coverage/**'
        ]
    },

    // Apply recommended TypeScript linting rules
    ...tseslint.configs.recommended,

    {
        files: ['src/**/*.ts'],

        // Configure TypeScript language settings
        languageOptions: {
            parser: tseslint.parser,
            ecmaVersion: 2022,
            sourceType: 'module'
        },

        // Enforce consistent coding practices
        rules: {
            // Detect unused variables and parameters
            '@typescript-eslint/no-unused-vars': [
                'error',
                {
                    argsIgnorePattern: '^_',
                    varsIgnorePattern: '^_'
                }
            ],

            // Encourage proper TypeScript types
            '@typescript-eslint/no-explicit-any': 'warn',

            // Allow empty extension lifecycle functions
            '@typescript-eslint/no-empty-function': 'off',

            // Require strict equality comparisons
            'eqeqeq': ['error', 'always'],

            // Require braces around conditional statements
            'curly': ['error', 'all'],

            // Prevent unnecessary variable reassignment
            'prefer-const': 'error',

            // Prevent the use of var
            'no-var': 'error',

            // Detect unreachable code
            'no-unreachable': 'error',

            // Prevent duplicate imports
            'no-duplicate-imports': 'error',

            // Warn about unnecessary console statements
            'no-console': 'warn'
        }
    }
];
