// The small build of hls.js has the same types, but its package doesn't say so.
declare module 'hls.js/light' {
  export { default } from 'hls.js';
}
