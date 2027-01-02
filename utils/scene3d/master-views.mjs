// Two eye-level viewpoints in the same scene, with the normal controls and
// live device geometry. Position and aim are in plan centimetres.
const eyes = {
  door: { from: [682, 152, 321], at: [951, 107, 384], field: 69 },
  window: { from: [665, 140, 296], at: [808, 133, 558], field: 57 },
}
export function eyeCamera(T, view, mode) {
  const { camera, orbit, width, height, pose } = view
  const { from, at, field } = eyes[mode]
  const [x, y, z] = from
  const dx = at[0] - x,
    dz = at[2] - z
  const yaw = Math.atan2(dx, dz) + orbit.yaw
  const pitch = Math.atan2(y - at[1], Math.hypot(dx, dz)) + orbit.pitch
  const visibleWidth = Math.max(0.42, (width - pose.shift * 2) / height)
  // Protect the horizontal field of view on portrait screens. Limit the
  // wide-angle distortion on short, wide desktop windows.
  const vertical = T.MathUtils.radToDeg(2 * Math.atan(0.51 / visibleWidth))
  const base = Math.min(91, Math.max(field, vertical))
  camera.fov = Math.min(94, base * view.view.zoom)
  camera.near = 0.035
  camera.position.set(x / 100 - 5.3, y / 100, z / 100 - 3.615)
  camera.lookAt(
    camera.position.x + Math.sin(yaw) * Math.cos(pitch),
    camera.position.y - Math.sin(pitch),
    camera.position.z + Math.cos(yaw) * Math.cos(pitch),
  )
  camera.setViewOffset(width, height, pose.shift, pose.shiftY, width, height)
}
