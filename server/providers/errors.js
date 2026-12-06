export class ProviderError extends Error {
    constructor(message, { status, userMessage, retryable = false } = {}) {
        super(message);
        this.status = status;
        this.userMessage = userMessage || message;
        this.retryable = retryable;
    }
}
