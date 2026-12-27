import * as vscode from 'vscode';
import axios from 'axios';

// Define the expected response from the backend
interface RefactorResponse {
    original_code: string;
    refactored_code: string;
    explanation: string;
}

// Default backend configuration
const defaultBackend = 'https://code-refine-ai.onrender.com';

// Detect existing merge conflict markers
const markers = /^(?:<{7}|={7}|>{7}|\|{7})/m;

// Retrieve and validate the backend URL
function backendUrl(): string {
    const setting = vscode.workspace
        .getConfiguration('coderefine-ai')
        .inspect<string>('backendUrl')?.globalValue;

    const url = new URL(setting?.trim() || defaultBackend);

    const local = [
        'localhost',
        '127.0.0.1',
        '[::1]'
    ].includes(url.hostname);

    // Allow HTTPS connections and local development servers
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
        throw new Error('Use HTTPS or a local HTTP server.');
    }

    if (
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname !== '/'
    ) {
        throw new Error('Enter a valid backend URL without a path.');
    }

    return url.origin + '/refactor';
}

// Compare the original and refactored code line by line
function buildReview(before: string[], after: string[]): string[] {
    const rows = before.length;
    const cols = after.length;
    const review: string[] = [];

    // Create a merge conflict block for each group of changes
    function addChange(oldLines: string[], newLines: string[]) {
        if (oldLines.length || newLines.length) {
            review.push(
                '<<<<<<< CURRENT CODE',
                ...oldLines,
                '=======',
                ...newLines,
                '>>>>>>> GEMINI REFACTOR'
            );
        }
    }

    // Limit memory usage for large code selections
    if ((rows + 1) * (cols + 1) > 2000000) {
        addChange(before, after);
        return review;
    }

    // Find the longest common subsequence of unchanged lines
    const width = cols + 1;
    const lengths = new Uint32Array((rows + 1) * width);

    for (let i = rows - 1; i >= 0; i--) {
        for (let j = cols - 1; j >= 0; j--) {
            const k = i * width + j;

            lengths[k] = before[i] === after[j]
                ? 1 + lengths[k + width + 1]
                : Math.max(lengths[k + width], lengths[k + 1]);
        }
    }

    let i = 0;
    let j = 0;
    let oldStart = 0;
    let newStart = 0;

    // Separate modified lines from unchanged lines
    while (i < rows && j < cols) {
        if (before[i] === after[j]) {
            addChange(
                before.slice(oldStart, i),
                after.slice(newStart, j)
            );

            review.push(before[i]);

            i++;
            j++;

            oldStart = i;
            newStart = j;
        } else if (
            lengths[(i + 1) * width + j] >=
            lengths[i * width + j + 1]
        ) {
            i++;
        } else {
            j++;
        }
    }

    // Include any remaining changes
    addChange(before.slice(oldStart), after.slice(newStart));

    return review;
}

// Convert backend errors into readable messages
function describeError(error: unknown): string {
    if (!axios.isAxiosError(error)) {
        return error instanceof Error
            ? error.message
            : 'Refactoring failed.';
    }

    // Handle request timeouts
    if (
        error.code === 'ECONNABORTED' ||
        error.code === 'ETIMEDOUT'
    ) {
        return 'Request timed out. Try a smaller code selection.';
    }

    // Handle HTTP response errors
    switch (error.response?.status) {
        case 400:
        case 422:
            return 'Invalid code selection or request format.';

        case 429:
            return 'Request limit reached. Please try again later.';

        case 502:
            return 'Gemini could not generate a valid response.';

        case 503:
            return 'The backend is temporarily unavailable.';

        default:
            return error.response
                ? `Backend error: HTTP ${error.response.status}`
                : 'Unable to connect to the CodeRefine backend.';
    }
}

// Handle the refactoring command
async function refactor(): Promise<void> {
    const editor = vscode.window.activeTextEditor;

    // Verify that the user has selected a block of code
    if (!editor || editor.selections.length !== 1 || editor.selection.isEmpty) {
        vscode.window.showWarningMessage(
            'Select a block of code first.'
        );
        return;
    }

    const document = editor.document;
    const selection = editor.selection;
    const version = document.version;
    const originalCode = document.getText(selection);
    const { start, end } = selection;

    // Validate the selected code
    if (!originalCode.trim()) {
        vscode.window.showWarningMessage(
            'The selected code cannot be empty.'
        );
        return;
    }

    // Match the backend's input size limit
    if (originalCode.length > 50000) {
        vscode.window.showWarningMessage(
            'Please select fewer than 50,000 characters.'
        );
        return;
    }

    // Prevent nested merge conflicts
    if (markers.test(originalCode)) {
        vscode.window.showWarningMessage(
            'Resolve existing merge conflicts before refactoring.'
        );
        return;
    }

    // Make sure conflict markers begin on complete lines
    if (
        start.character !== 0 ||
        (end.character !== 0 &&
            end.character !== document.lineAt(end.line).text.length)
    ) {
        vscode.window.showWarningMessage(
            'Select complete lines, including indentation.'
        );
        return;
    }

    const endpoint = backendUrl();

    // Ask for confirmation before sending source code
    const consent = await vscode.window.showInformationMessage(
        `Send selected code to ${new URL(endpoint).origin} for refactoring?`,
        {
            modal: true,
            detail: 'Remove any sensitive information before continuing.'
        },
        'Send selection'
    );

    if (!consent) {
        return;
    }

    // Prevent overwriting edits made during the request
    function checkVersion() {
        if (document.isClosed || document.version !== version) {
            throw new Error(
                'The document has changed. Please select the code again.'
            );
        }
    }

    checkVersion();

    // Display progress while waiting for Gemini
    const result = await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: 'CodeRefine AI: Refactoring code...',
            cancellable: true
        },
        async (_, token) => {
            const controller = new AbortController();

            // Allow the user to cancel the request
            const cancel = token.onCancellationRequested(() => {
                controller.abort();
            });

            try {
                // Send the selected code to the FastAPI backend
                const response = await axios.post<RefactorResponse>(
                    endpoint,
                    {
                        code: originalCode,
                        language: document.languageId,
                        instruction:
                            'Refactor this code while preserving functionality and indentation.'
                    },
                    {
                        timeout: 60000,
                        signal: controller.signal,
                        maxRedirects: 0
                    }
                );

                if (token.isCancellationRequested) {
                    return undefined;
                }

                return response.data;
            } finally {
                cancel.dispose();
            }
        }
    );

    if (result === undefined) {
        return;
    }

    checkVersion();

    // Validate the backend response
    if (
        !result ||
        result.original_code !== originalCode ||
        typeof result.refactored_code !== 'string' ||
        !result.refactored_code.trim() ||
        typeof result.explanation !== 'string' ||
        !result.explanation.trim() ||
        result.refactored_code.length > 100000 ||
        markers.test(result.refactored_code)
    ) {
        throw new Error(
            'Invalid backend response. Your code was left unchanged.'
        );
    }

    // Preserve the original document's line endings
    const eol = document.eol === vscode.EndOfLine.CRLF
        ? '\r\n'
        : '\n';

    // Normalize line endings before comparing code
    const splitLines = (text: string): string[] => {
        return text
            .replace(/\r\n?/g, '\n')
            .replace(/\n$/, '')
            .split('\n');
    };

    const before = splitLines(originalCode);
    const after = splitLines(result.refactored_code);

    // Avoid creating a review when no changes were made
    if (before.join('\n') === after.join('\n')) {
        vscode.window.showInformationMessage(
            'Gemini suggested no changes.'
        );
        return;
    }

    // Generate individual merge conflict blocks
    const review = buildReview(before, after);

    const changeCount = review.filter(
        line => line === '<<<<<<< CURRENT CODE'
    ).length;

    // Display Gemini's explanation before opening the review
    const choice = await vscode.window.showInformationMessage(
        `CodeRefine AI suggested ${changeCount} change(s).`,
        {
            modal: true,
            detail: result.explanation
        },
        'Open review'
    );

    if (!choice) {
        return;
    }

    checkVersion();

    // Open a temporary document to protect the original source code
    const draft = await vscode.workspace.openTextDocument({
        language: document.languageId,
        content: review.join(eol) + eol
    });

    await vscode.window.showTextDocument(draft, {
        preview: false
    });

    // Wait for the user to review each suggested change
    while (true) {
        const apply = await vscode.window.showInformationMessage(
            'Resolve the suggested changes. Current keeps your code, ' +
            'Incoming accepts Gemini. Click Apply review when finished.',
            'Apply review',
            'Cancel'
        );

        if (apply !== 'Apply review' || draft.isClosed) {
            return;
        }

        // Check for unresolved merge conflicts
        if (!markers.test(draft.getText())) {
            break;
        }

        await vscode.window.showWarningMessage(
            'Resolve all remaining conflicts before applying changes.'
        );
    }

    const resolvedCode = draft.getText();

    // Prevent accidental deletion of the selected code
    if (!resolvedCode.trim()) {
        throw new Error(
            'The reviewed code is empty. Your original code was preserved.'
        );
    }

    // Restore the original line endings and selection boundaries
    const replacement = splitLines(resolvedCode).join(eol) +
        (originalCode.endsWith('\n') ? eol : '');

    // Handle cases where the user rejected every suggestion
    if (replacement === originalCode) {
        vscode.window.showInformationMessage(
            'Original code retained.'
        );
        return;
    }

    checkVersion();

    // Return to the original document
    const target = await vscode.window.showTextDocument(document);

    checkVersion();

    // Apply the approved changes as a single editor operation
    const applied = await target.edit(editBuilder => {
        editBuilder.replace(selection, replacement);
    });

    if (!applied) {
        throw new Error('Unable to apply the reviewed changes.');
    }

    vscode.window.showInformationMessage(
        'Changes applied successfully. You can discard the temporary review.'
    );
}

// Register the extension command
export function activate(context: vscode.ExtensionContext) {
    const disposable = vscode.commands.registerCommand(
        'coderefine-ai.refactor',
        async () => {
            try {
                await refactor();
            } catch (error: unknown) {
                // Ignore requests cancelled by the user
                if (!axios.isCancel(error)) {
                    vscode.window.showErrorMessage(
                        describeError(error)
                    );
                }
            }
        }
    );

    context.subscriptions.push(disposable);
}

// Called when the extension is deactivated
export function deactivate() {}
