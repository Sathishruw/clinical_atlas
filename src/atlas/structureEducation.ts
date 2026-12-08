import type { Structure } from './model.ts'
import { tissueOf } from './structureSearch.ts'

const arm = 'https://openstax.org/books/anatomy-and-physiology-2e/pages/11-5-muscles-of-the-pectoral-girdle-and-upper-limbs'
const knee = 'https://orthoinfo.aaos.org/en/diseases--conditions/anterior-cruciate-ligament-acl-injuries/'
const quadriceps = 'https://orthoinfo.aaos.org/en/diseases--conditions/quadriceps-tendon-tear/'

const structureNotes: [RegExp, string, string][] = [
  [/^(?:triceps-(?:(?:long|medial|lateral)-)?(?:left|right)|muscle-body-triceps-brachii)$/, 'The triceps brachii is at the back of the upper arm. Its three heads work together to straighten the elbow.', arm],
  [/^biceps-/, 'The biceps brachii is at the front of the upper arm. It helps bend the elbow and turn the palm upward.', arm],
  [/^knee-acl-/, 'The ACL crosses the inside of the knee. It helps keep the shinbone from sliding too far forward and helps stabilize the knee as it turns.', knee],
  [/^knee-pcl-/, 'The PCL crosses behind the ACL and helps keep the shinbone from sliding too far backward.', knee],
  [/^knee-[ml]cl-/, 'The collateral ligaments run along the sides of the knee and help limit side-to-side motion.', knee],
  [/quadriceps-tendon/, 'The quadriceps tendon connects the thigh muscles to the kneecap. It transmits the force used to straighten the knee.', quadriceps],
]

const tissueNotes = {
  muscle: 'Skeletal muscles produce force to move and stabilize parts of the body.',
  ligament: 'Ligaments connect bones and help stabilize joints.',
  tendon: 'Tendons carry force from muscles to bones.',
  cartilage: 'Cartilage supports the joint and helps its surfaces move smoothly.',
} as const

export function structureEducation(structure: Structure) {
  const matching = structureNotes.find(([pattern]) => pattern.test(structure.id))
  if (matching) return { text: matching[1], url: matching[2] }
  const tissue = tissueOf(structure)
  if (tissue && Object.hasOwn(tissueNotes, tissue)) return { text: tissueNotes[tissue as keyof typeof tissueNotes], url: undefined }
  return undefined
}
