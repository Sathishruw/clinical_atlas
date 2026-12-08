const tissue = {
  skin: 0x82919d,
  bone: 0xd4c5a6,
  ligament: 0xaebdc2,
  tendon: 0xcdb8a1,
  cartilage: 0x91b6bb,
  muscle: 0x96615e,
  airway: 0x86b8b7,
  lung: 0xdb9498,
  heart: 0xb75f69,
  artery: 0xc57275,
  vein: 0x738cb2,
  liver: 0x98665e,
  digestive: 0xc99d76,
  kidney: 0xab747e,
  urinary: 0xc79c7d,
  neural: 0xc2aebc,
  lymphatic: 0xa6a285,
  reproductive: 0xb47f94,
};

const part = (id, label, names, color, options = {}) => ({
  id, label, names: Array.isArray(names) ? names : [names],
  color: tissue[color], tissue: color, ...options,
});
const group = (id, label, children, concept, laterality) => ({ id, label, children, concept, laterality });
const sides = [
  { name: 'left', suffix: 'L', label: 'Left' },
  { name: 'right', suffix: 'R', label: 'Right' },
];

export function anatomyLayers(sex) {
  const prefix = sex === 'male' ? 'VH_M_' : 'VH_F_';
  const p = name => prefix + name;
  const paired = make => sides.map((side) => make(side));
  const vertebrae = [
    ['cervical', 'Cervical spine', 'C', 7],
    ['thoracic', 'Thoracic spine', 'T', 12],
    ['lumbar', 'Lumbar spine', 'L', 5],
  ].map(([region, label, letter, count]) =>
    group(`spine-${region}`, label, Array.from({ length: count }, (_, i) =>
      part(`vertebra-${letter.toLowerCase()}${i + 1}`, `${letter}${i + 1} vertebra`,
        p(`${region}_vertebra_${i + 1}`), 'bone', { target: 900 }))));
  const spinalDiscs = part('intervertebral-discs', 'Intervertebral discs',
    new RegExp('^' + prefix + 'intervertebral_disk_of_(axis|[a-z]+_(?:cervical|thoracic|lumbar)_vertebra)$'),
    'cartilage', { target: 400 });
  const knees = paired(({ name, label, suffix }) =>
    group(`knee-${name}`, `${label} knee`, [
      part(`knee-patella-${name}`, `${label} patella`, p(`patella_${suffix}`), 'bone', { laterality: name }),
      part(`knee-acl-${name}`, `${label} anterior cruciate ligament (ACL)`, [
        p(`anterior_cruciate_ligament_of_knee_${suffix}`),
        p(`anterior_cruciate_ligament_of_knee_joint_${suffix}`),
      ], 'ligament', { laterality: name, aliases: ['ACL'] }),
      part(`knee-pcl-${name}`, `${label} posterior cruciate ligament (PCL)`, [
        p(`posterior_cruciate_ligament_of_knee_${suffix}`),
        p(`posterior_cruciate_ligament_of_knee_joint_${suffix}`),
      ], 'ligament', { laterality: name, aliases: ['PCL'] }),
      group(`knee-collateral-ligaments-${name}`, `${label} knee collateral ligaments`, [
        part(`knee-lcl-${name}`, `${label} lateral collateral ligament (LCL)`,
          p(`fibular_collateral_ligament_${suffix}`), 'ligament',
          { laterality: name, aliases: ['LCL', 'fibular collateral ligament'] }),
        part(`knee-mcl-${name}`, `${label} medial collateral ligament (MCL)`, [
          p(`${name}_tibial_collateral_ligament`),
          p(`${name}_tibial_collaterial_ligament`),
        ], 'ligament', { laterality: name, aliases: ['MCL', 'tibial collateral ligament'] }),
      ], undefined, name),
      part(`knee-anterolateral-ligament-${name}`, `${label} anterolateral ligament`,
        p(`anterolateral_ligament_of_knee_${suffix}`), 'ligament', { laterality: name }),
      part(`knee-patellar-ligament-${name}`, `${label} patellar ligament`,
        p(`patellar_ligament_${suffix}`), 'ligament', { laterality: name, aliases: ['patellar tendon'] }),
      part(`knee-quadriceps-tendon-${name}`, `${label} quadriceps tendon`,
        p(`tendon_of_quadriceps_femoris_${suffix}`), 'tendon', { laterality: name }),
      part(`knee-meniscus-${name}`, `${label} knee meniscus`,
        p(`meniscus_${suffix}`), 'cartilage', { laterality: name }),
      part(`knee-articular-cartilage-${name}`, `${label} knee articular cartilage`,
        p(`articular_cartilage_of_knee_${suffix}`), 'cartilage', { laterality: name, target: 1000 }),
    ], name === 'left' ? 'FMA:24978' : 'FMA:24977', name));
  const legBones = paired(({ name, label, suffix }) =>
    group(`leg-bones-${name}`, `${label} leg bones`,
      [['femur', 'femur'], ['tibia', 'tibia'], ['fibula', 'fibula']].map(([bone, boneName]) =>
        part(`${bone}-${name}`, `${label} ${boneName}`, p(`${bone}_${suffix}`),
          'bone', { laterality: name, target: 1800 }))));
  const eyeMuscles = paired(({ name, label, suffix }) =>
    group(`eye-muscles-${name}`, `${label} extraocular muscles`, [
      ['medial', 'rectus'], ['lateral', 'rectus'], ['inferior', 'rectus'], ['superior', 'rectus'],
      ['inferior', 'oblique'], ['superior', 'oblique'],
    ].map(([direction, type]) => part(`eye-${direction}-${type}-${name}`, `${label} ${direction} ${type} muscle`,
      p(`${direction}_${type}_extraocular_muscle_${suffix}`), 'muscle', { laterality: name, target: 450 })), undefined, name));
  const lungs = paired(({ name, label, suffix }) => {
    const lobes = name === 'left' ? ['upper', 'lower'] : ['upper', 'middle', 'lower'];
    return group(`lung-${name}`, `${label} lung`, lobes.map(lobe =>
      part(`lung-${name}-${lobe}-lobe`, `${label} ${lobe} lung lobe`, [
        p(`${suffix}_lung_${lobe}_lobe`), p(`lungs_${suffix}_${lobe}_lobe`),
        p(`lung_${suffix}_${lobe}_lobe`),
      ], 'lung', { laterality: name, branch: true, target: 850 })),
    name === 'left' ? 'UBERON:0002168' : 'UBERON:0002167', name);
  });
  const airway = group('airways', 'Trachea and bronchi', [
    part('trachea', 'Trachea', p('trachea'), 'airway', { target: 2200 }),
    ...paired(({ name, label }) => part(`bronchus-${name}`, `${label} main bronchus`, p(`${name}_main_bronchus`),
      'airway', { laterality: name, target: 1000 })),
    ...paired(({ name, label }) => part(`bronchial-branches-${name}`, `${label} bronchial branches`,
      new RegExp('^' + prefix + name + '_(?!main).*bronchus$'), 'airway', { laterality: name, target: 475 })),
  ], 'UBERON:0007196');
  const ventricles = paired(({ name, label }) =>
    part(`heart-ventricle-${name}`, `${label} ventricle`, [
      p(`${name}_ventricle`), p(`heart_${name}_ventricle`),
    ], 'heart', { laterality: name, target: 2600 }));
  const kidneys = paired(({ name, label, suffix }) =>
    part(`kidney-${name}`, `${label} kidney`, p(`kidney_capsule_${suffix}`), 'kidney', {
      laterality: name, target: 2300, concept: name === 'left' ? 'UBERON:0004538' : 'UBERON:0004539',
      children: [
        part(`kidney-cortex-${name}`, `Outer cortex of ${name} kidney`,
          p(`outer_cortex_of_kidney_${suffix}`), 'kidney', { laterality: name, target: 1800 }),
        part(`kidney-hilum-${name}`, `Hilum of ${name} kidney`,
          p(`hilum_of_kidney_${suffix}`), 'kidney', { laterality: name, target: 1000 }),
        part(`renal-pelvis-${name}`, `${label} renal pelvis`,
          p(`renal_pelvis_${suffix}`), 'urinary', { laterality: name, target: 900 }),
      ],
    }));
  const reproductive = sex === 'male'
    ? [part('prostate', 'Prostate', p('prostate_gland'), 'reproductive', {
        branch: true, target: 950,
        children: [
          part('prostate-transition-zone', 'Prostate transition zone',
            p('transition_zone_of_prostate'), 'reproductive', { branch: true, target: 650 }),
          part('prostate-peripheral-zone', 'Prostate peripheral zone',
            p('peripheral_zone_of_prostate'), 'reproductive', { branch: true, target: 650 }),
        ],
      })]
    : [
      part('uterus', 'Uterus', p('uterus'), 'reproductive', {
        branch: true, target: 950,
        children: [part('cervix', 'Cervix', p('cervix'), 'reproductive', { target: 800 })],
      }),
      ...paired(({ name, label }) => part(`ovary-${name}`, `${label} ovary`, p(`${name}_ovary`),
        'reproductive', { laterality: name })),
      ...paired(({ name, label, suffix }) => part(`fallopian-tube-${name}`, `${label} fallopian tube`,
        [p(`fallopian_tube_${suffix}`), p(`${name}_fallopian_tube`)], 'reproductive',
        { laterality: name, branch: true, target: 700 })),
    ];

  return {
    surface: [part('skin', 'Body surface', p('skin'), 'skin', { target: 34_000, error: 0.0035 })],
    'body-regions': [
      part('head-region', 'Head surface', p('skin'), 'skin', { derivedFrom: 'skin' }),
      ...paired(({ name, label }) =>
        part(`hand-${name}`, `${label} hand surface`, p('skin'), 'skin',
          { derivedFrom: 'skin', laterality: name })),
    ],
    skeletal: [
      group('spine', 'Spine', [...vertebrae, spinalDiscs]),
      part('pelvis', 'Pelvis', p('pelvis'), 'bone', {
        branch: true, target: 1400,
        children: [part('sacrum', 'Sacrum', p('sacrum'), 'bone', { target: 2000 })],
      }),
      ...legBones,
      ...knees,
      part('sternum', 'Sternum', p('sternum'), 'bone', { optional: true, target: 1500 }),
      part('hyoid', 'Hyoid bone', p('hyoid'), 'bone', { optional: true, target: 1000 }),
    ],
    cardiopulmonary: [
      group('heart', 'Heart', [
        ...paired(({ name, label }) => part(`heart-atrium-${name}`, `${label} atrium`,
          p(`${name}_cardiac_atrium`), 'heart', { laterality: name, target: 2600 })),
        ...ventricles,
        part('heart-septum', 'Interventricular septum', p('interventricular_septum'), 'heart', { target: 1500 }),
        ...['aortic', 'pulmonary', 'mitral', 'tricuspid'].map(valve =>
          part(`heart-valve-${valve}`, `${valve[0].toUpperCase() + valve.slice(1)} valve`,
            p(`${valve}_valve`), 'heart', { target: 1000 })),
      ], 'UBERON:0000948'),
      group('lungs', 'Lungs', lungs, 'UBERON:0002048'),
      airway,
    ],
    digestive: [
      part('liver', 'Liver', [
        p('liver_capsule'), p('capsule_of_the_liver'), p('bare_area_of_liver'), p('diaphragmatic_surface_of_liver'),
        p('diaphragmatic_surface'),
      ], 'liver', { target: 2700, concept: 'UBERON:0002107' }),
      part('gallbladder', 'Gallbladder', p('gallbladder'), 'digestive', { target: 950 }),
      part('pancreas', 'Pancreas', p('pancreas'), 'digestive', {
        branch: true, target: 1100,
        children: [part('pancreas-head', 'Head of pancreas', p('head_of_pancreas'), 'digestive', { target: 1000 })],
      }),
      part('small-intestine', 'Small intestine', p('small_intestine'), 'digestive', { branch: true, target: 1200 }),
      part('colon', 'Colon', p('colon'), 'digestive', { branch: true, target: 1000 }),
    ],
    urinary: [
      group('kidneys', 'Kidneys', kidneys, 'UBERON:0002113'),
      ...paired(({ name, label, suffix }) => part(`ureter-${name}`, `${label} ureter`,
        [p(`ureter_${suffix}`), p(`${name}_ureter`)], 'urinary', { laterality: name, target: 700 })),
      part('bladder', 'Urinary bladder', p('urinary_bladder'), 'urinary', { branch: true, target: 1300 }),
    ],
    vascular: [
      part('aorta', 'Aorta', [p('ascending_aorta'), p('aortic_arch'), p('descending_aorta_a'), p('descending_aorta_b')],
        'artery', { target: 2000, concept: 'UBERON:0000947' }),
      part('coronary-arteries', 'Coronary arteries',
        new RegExp('^' + prefix + '(?:left_|right_)?coronary_arter(?:y|ies)(_|$)'), 'artery', { branch: true, target: 700 }),
      part('vena-cava', 'Vena cava', new RegExp('^' + prefix + '(?:inferior|superior)_vena_cava(?:_|$)'),
        'vein', { branch: true, target: 900 }),
    ],
    nervous: [
      part('brain', 'Brain', 'Allen_brain', 'neural', {
        branch: true, target: 165,
        children: paired(({ name, label, suffix }) => part(`brain-hemisphere-${name}`, `${label} brain hemisphere`,
          new RegExp('^Allen_brain_hemisphere_' + suffix + '$', 'i'), 'neural',
          { branch: true, laterality: name, target: 245 })),
      }),
      part('spinal-cord', 'Spinal cord', p('spinal_cord'), 'neural', { branch: true, target: 260 }),
    ],
    lymphatic: [
      part('spleen', 'Spleen', p('spleen'), 'lymphatic', { branch: true, target: 850 }),
      part('thymus', 'Thymus', p('thymus'), 'lymphatic', { branch: true, target: 650 }),
    ],
    muscular: [
      group('muscles-eye', 'Muscles of the eyes', eyeMuscles),
      group('muscles-knee', 'Selected thigh muscles', paired(({ name, label, suffix }) =>
        part(`rectus-femoris-${name}`, `${label} rectus femoris`, p(`rectus_femoris_${suffix}`), 'muscle',
          { laterality: name, target: 1250, aliases: ['quadriceps', 'thigh muscle'] }))),
    ],
    reproductive,
  };
}
