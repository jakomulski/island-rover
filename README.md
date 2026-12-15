# Island Rover

A small 3D driving game that runs in the browser, with a one-minute test that shows what a device can handle.

Play: https://jakomulski.github.io/island-rover/

Built with Babylon.js, Havok physics and TypeScript. The models are made by a Blender script.

```
npm install
npm run dev       # develop
npm run models    # rebuild src/kit.glb (needs Blender 5)
npm run build     # one self-contained dist/index.html
```

Add `#webgl` to the address to use WebGL instead of WebGPU. The `gh-pages` branch holds the published build.
