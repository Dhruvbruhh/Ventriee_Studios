/**
 * The safeStorage mock shared by the orchestrator suites. The main process reads
 * `electron.safeStorage` at startup, so every suite that builds a Store mocks it
 * identically; keeping that in one place stops the four copies from drifting.
 */
export function mockElectron() {
  return {
    safeStorage: {
      isEncryptionAvailable: () => true,
      getSelectedStorageBackend: () => 'gnome_libsecret',
      encryptString: (v: string) => Buffer.from(v),
      decryptString: (v: Buffer) => v.toString()
    }
  }
}
