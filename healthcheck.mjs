/** For the HEALTHCHECK of the image. The transfer service listens to nobody: Kubernetes looks at its ALIVE_FILE */
const response = await fetch(`http://localhost:${process.env.SERVER_PORT}/health-check`, {
    signal: AbortSignal.timeout(3000),
}).catch(() => undefined);

process.exit(response?.ok ? 0 : 1);
