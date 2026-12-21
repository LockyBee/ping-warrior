// Canvas PNG encoders may emit RGBA even with an opaque context.
// Store just three channels and a Sub filter for each scanline.
const table = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let j = 0; j < 8; j++) i = (i >>> 1) ^ ((i & 1) ? 0xedb88320 : 0)
  return i >>> 0
})

function chunk(type: string, data = new Uint8Array()) {
  const out = new Uint8Array(data.length + 12)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  out.set(new TextEncoder().encode(type), 4)
  out.set(data, 8)
  let crc = 0xffffffff
  for (let i = 4; i < out.length - 4; i++) crc = table[(crc ^ out[i]) & 255] ^ (crc >>> 8)
  view.setUint32(out.length - 4, ~crc)
  return out
}

export async function rgbPng({ width, height, data }: ImageData) {
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header[8] = 8
  header[9] = 2
  const scan = new Uint8Array((width * 3 + 1) * height)
  let i = 0, pos = 0
  for (let y = 0; y < height; y++) {
    scan[pos++] = 1
    for (let x = 0; x < width; x++) {
      if (data[i + 3] !== 255) throw new Error('The scorecard must be opaque')
      for (let c = 0; c < 3; c++, i++) scan[pos++] = data[i] - (x ? data[i - 4] : 0)
      i++
    }
  }
  const stream = new Blob([scan]).stream().pipeThrough(new CompressionStream('deflate'))
  const compressed = await new Response(stream).arrayBuffer()
  return new Blob([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', new Uint8Array(compressed)), chunk('IEND'),
  ], { type: 'image/png' })
}
