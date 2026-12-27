// Three's FBX loader and glTF exporter expect a few browser objects.
export function installDomStubs() {
  globalThis.window ??= globalThis;
  globalThis.self ??= globalThis;
  globalThis.document ??= {
    createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_) {}, style: {} }),
  };
  globalThis.FileReader ??= class {
    async readAsArrayBuffer(blob) { this.result = await blob.arrayBuffer(); this.onloadend?.(); this.onload?.(); }
    async readAsDataURL(blob) {
      this.result = `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`;
      this.onloadend?.(); this.onload?.();
    }
  };
}
