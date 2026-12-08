import type { CatalogCode } from './terminology.ts'

export interface EducationEntry {
  title: string
  aliases: string[]
  explanation: string
  educationUrl?: string
}

const kneeEducation = 'https://medlineplus.gov/kneeinjuriesanddisorders.html'
const kneePain = 'Knee pain describes a symptom around the joint. Many structures can cause it, including cartilage, ligaments, tendons, and bone.'
const handEducation = 'https://medlineplus.gov/handinjuriesanddisorders.html'
const handPain = 'Hand pain describes where discomfort is felt. Several parts of the hand can contribute to pain, including joints, tendons, and nerves.'
const aclEducation = 'https://medlineplus.gov/ency/article/001074.htm'
const aclSprain = 'The ACL is a band of tissue inside the knee that helps keep the shinbone from sliding too far forward. An ACL sprain means this ligament has been stretched or torn. The code does not describe how severe the injury is.'
const tricepsStrain = 'A strain is an injury from stretching or tearing tissue. This code refers to the triceps area at the back of the upper arm, where the muscle and tendon help straighten the elbow. The final A refers to an encounter during active treatment.'
const achillesTendinitis = 'The Achilles tendon connects the calf muscles to the heel. Tendinitis can make this tendon painful and swollen.'

export const PATIENT_EDUCATION = {
  version: '1.4.0',
  locale: 'en-US',
  named: {
    triceps: {
      explanation: 'The triceps brachii is a muscle at the back of the upper arm that helps straighten the elbow. Triceps pain describes where the discomfort is felt. The symptom alone does not identify the cause.',
      educationUrl: 'https://openstax.org/books/anatomy-and-physiology-2e/pages/11-5-muscles-of-the-pectoral-girdle-and-upper-limbs',
    },
  },
  entries: {
    'M25.561': {
      title: 'Right knee pain',
      aliases: [],
      explanation: kneePain,
      educationUrl: kneeEducation,
    },
    'M25.562': {
      title: 'Left knee pain',
      aliases: [],
      explanation: kneePain,
      educationUrl: kneeEducation,
    },
    'M25.569': {
      title: 'Knee pain, side unspecified',
      aliases: ['knee pain'],
      explanation: kneePain,
      educationUrl: kneeEducation,
    },
    'J45.909': {
      title: 'Asthma',
      aliases: ['unspecified asthma'],
      explanation: 'Asthma affects the tubes that carry air into and out of the lungs. These airways can become swollen and narrowed, which may cause coughing, wheezing, or chest tightness.',
      educationUrl: 'https://medlineplus.gov/asthma.html',
    },
    'N18.31': {
      title: 'Chronic kidney disease',
      aliases: ['CKD', 'stage 3a CKD', 'CKD stage 3a', 'stage 3a chronic kidney disease'],
      explanation: 'Chronic kidney disease means the kidneys have lasting damage and have more difficulty filtering waste and extra water from the blood.',
      educationUrl: 'https://medlineplus.gov/chronickidneydisease.html',
    },
    I10: {
      title: 'High blood pressure',
      aliases: ['hypertension', 'essential hypertension', 'primary hypertension'],
      explanation: 'Blood pressure measures the force of blood pushing against artery walls. High blood pressure means that force stays higher than it should over time.',
      educationUrl: 'https://medlineplus.gov/highbloodpressure.html',
    },
    'E11.9': {
      title: 'Type 2 diabetes',
      aliases: ['type 2 diabetes mellitus', 'type II diabetes'],
      explanation: 'Type 2 diabetes raises blood sugar because the body does not use insulin well, does not make enough insulin, or both.',
      educationUrl: 'https://medlineplus.gov/diabetestype2.html',
    },
    'Z00.00': {
      title: 'Routine adult checkup',
      aliases: ['annual physical', 'routine adult medical examination'],
      explanation: 'A routine adult checkup is a preventive visit. The reason for the visit can be recorded separately from any medical problems discussed.',
    },
    'D25.9': {
      title: 'Uterine fibroids',
      aliases: ['uterine fibroid', 'uterine leiomyoma'],
      explanation: 'Fibroids are noncancerous growths made of muscle and other tissue that develop in or around the uterus.',
      educationUrl: 'https://medlineplus.gov/uterinefibroids.html',
    },
    'N40.0': {
      title: 'Enlarged prostate',
      aliases: ['BPH', 'benign prostatic hyperplasia', 'benign prostate enlargement'],
      explanation: 'Benign prostatic hyperplasia means the prostate gland is enlarged. The prostate sits just below the bladder.',
      educationUrl: 'https://medlineplus.gov/enlargedprostatebph.html',
    },
    'M79.10': {
      title: 'Muscle pain',
      aliases: ['muscle ache', 'muscle aches', 'muscle pains', 'myalgia'],
      explanation: 'Myalgia means muscle pain or aching. It can affect one muscle or several muscles, and the term alone does not tell us the cause.',
      educationUrl: 'https://medlineplus.gov/ency/article/003178.htm',
    },
    'R51.9': {
      title: 'Headache',
      aliases: ['headaches', 'head ache', 'head aches', 'head pain'],
      explanation: 'A headache is pain or discomfort felt in the head. This general term can describe several different types of headache.',
      educationUrl: 'https://medlineplus.gov/headache.html',
    },
    'M79.641': {
      title: 'Right hand pain',
      aliases: ['right hand ache', 'right hand aches'],
      explanation: handPain,
      educationUrl: handEducation,
    },
    'M79.642': {
      title: 'Left hand pain',
      aliases: ['left hand ache', 'left hand aches'],
      explanation: handPain,
      educationUrl: handEducation,
    },
    'M79.643': {
      title: 'Hand pain, side unspecified',
      aliases: ['hand pain', 'hand ache', 'hand aches'],
      explanation: handPain,
      educationUrl: handEducation,
    },
    'S83.511A': {
      title: 'Right ACL sprain',
      aliases: ['right anterior cruciate ligament sprain'],
      explanation: aclSprain,
      educationUrl: aclEducation,
    },
    'S83.512A': {
      title: 'Left ACL sprain',
      aliases: ['left anterior cruciate ligament sprain'],
      explanation: aclSprain,
      educationUrl: aclEducation,
    },
    'S46.311A': {
      title: 'Right triceps strain',
      aliases: ['right triceps muscle strain', 'right triceps brachii strain', 'strain of right triceps'],
      explanation: tricepsStrain,
      educationUrl: 'https://medlineplus.gov/ency/article/000042.htm',
    },
    'S46.312A': {
      title: 'Left triceps strain',
      aliases: ['left triceps muscle strain', 'left triceps brachii strain', 'strain of left triceps'],
      explanation: tricepsStrain,
      educationUrl: 'https://medlineplus.gov/ency/article/000042.htm',
    },
    'M76.61': {
      title: 'Right Achilles tendinitis',
      aliases: ['right achilles tendonitis', 'tendinitis of right achilles tendon'],
      explanation: achillesTendinitis,
      educationUrl: 'https://medlineplus.gov/ency/article/001072.htm',
    },
    'M76.62': {
      title: 'Left Achilles tendinitis',
      aliases: ['left achilles tendonitis', 'tendinitis of left achilles tendon'],
      explanation: achillesTendinitis,
      educationUrl: 'https://medlineplus.gov/ency/article/001072.htm',
    },
  } satisfies Record<CatalogCode, EducationEntry>,
} as const
