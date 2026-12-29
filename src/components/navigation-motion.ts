// A quick response with about 1.7% overshoot from rest. Keep the longer
// collapse close to critical damping so the shell stays behind the title.
export const navigationSpring = {
  type: 'spring',
  stiffness: 460,
  damping: 34,
  mass: 1,
} as const

export const collapseSpring = { ...navigationSpring, stiffness: 560, damping: 42 }
