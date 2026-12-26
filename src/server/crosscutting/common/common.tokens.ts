export const CommonTokens = {
    ICORS: Symbol.for('ICORS'),
    IEnvironmentService: Symbol.for('IEnvironmentService'),
    IErrorHandler: Symbol.for('IErrorHandler'),
    ILanguage: Symbol.for('ILanguage'),
    ILoggerService: Symbol.for('ILoggerService'),
    IRequestId: Symbol.for('IRequestId'),
    IValidateOrigin: Symbol.for('IValidateOrigin'),
    ISecurityHeaders: Symbol.for('ISecurityHeaders'),
} as const;
