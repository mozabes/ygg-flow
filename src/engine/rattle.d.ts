declare module '*/vendor/rattle-host.js' {
  export function createHost(options: { write(fd: number, part: Uint8Array): void }): {
    rattle: WebAssembly.ModuleImports;
    attach(memory: WebAssembly.Memory): void;
  };
}
