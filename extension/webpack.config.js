// @ts-check

'use strict';

const path = require('path');

/** @type {import('webpack').Configuration} */
const config = {
    // Build the extension for the VS Code Node.js environment
    target: 'node',

    // Use development mode by default
    mode: 'development',

    // Main extension entry point
    entry: './src/extension.ts',

    // Configure the compiled extension output
    output: {
        path: path.resolve(__dirname, 'dist'),
        filename: 'extension.js',
        libraryTarget: 'commonjs2',
        devtoolModuleFilenameTemplate: '../[resource-path]',
        clean: true
    },

    // VS Code provides its own API at runtime
    externals: {
        vscode: 'commonjs vscode'
    },

    // Resolve TypeScript and JavaScript modules
    resolve: {
        extensions: ['.ts', '.js', '.json']
    },

    // Compile TypeScript source files
    module: {
        rules: [
            {
                test: /\.ts$/,
                exclude: /node_modules/,
                use: [
                    {
                        loader: 'ts-loader'
                    }
                ]
            }
        ]
    },

    // Generate source maps for debugging
    devtool: 'source-map',

    // Display compilation errors and warnings
    infrastructureLogging: {
        level: 'warn'
    }
};

module.exports = config;
