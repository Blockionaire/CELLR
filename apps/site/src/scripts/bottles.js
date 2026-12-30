// The bottles in 3D: shapes and glass. What is printed on them comes from a set of labels (labels/README.md).
import * as THREE from "three";

export const L = 3.4; // bottle length, as in the app's own 3D cellar
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const ease = (t) => t * t * (3 - 2 * t);
export const lathe = (pts, n) =>
  new THREE.LatheGeometry(
    pts.map(([x, y]) => new THREE.Vector2(x, y)),
    n,
  );
export const paint = (c) =>
  new THREE.MeshPhysicalMaterial({
    color: c,
    roughness: 0.08,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.15,
  });
export const foilMat = new THREE.MeshStandardMaterial({
  color: "#8e2a3f",
  roughness: 0.36,
  metalness: 0.7,
  envMapIntensity: 1.3,
});

// ---------- shapes, as [radius, height]
// Bordeaux: the outline of one of the app's own 2D bottle pictures, [half width, height] as parts of the length
const OUT = [
  [0.1097, 0.012],
  [0.1177, 0.03],
  [0.1207, 0.06],
  [0.1207, 0.12],
  [0.1207, 0.2],
  [0.1207, 0.3],
  [0.1208, 0.4],
  [0.1211, 0.5],
  [0.1211, 0.59],
  [0.1211, 0.61],
  [0.1211, 0.6187],
  [0.1211, 0.6273],
  [0.1204, 0.636],
  [0.1192, 0.6447],
  [0.1173, 0.6533],
  [0.1148, 0.662],
  [0.1112, 0.6707],
  [0.1068, 0.6793],
  [0.1013, 0.688],
  [0.0946, 0.6967],
  [0.0863, 0.7053],
  [0.0758, 0.714],
  [0.0646, 0.7227],
  [0.0565, 0.7313],
  [0.0517, 0.74],
  [0.0473, 0.76],
  [0.0467, 0.785],
  [0.0458, 0.85],
  [0.0451, 0.9],
  [0.0447, 0.93],
  [0.0446, 0.94],
  [0.0466, 0.945],
  [0.048, 0.95],
  [0.0481, 0.96],
  [0.0467, 0.975],
  [0.0438, 0.99],
  [0.0389, 0.997],
];
function sloped(r, body, sh, neck, lip, lipH, cap, fill, soft = 1.25) {
  // Burgundy, Champagne and flute slope from the middle
  const prof = [
    [0, 0],
    [r * 0.8, 0],
    [r * 0.94, 0.008 * L],
    [r * 0.99, 0.021 * L],
    [r, 0.035 * L],
    [r, body * L],
  ];
  for (let i = 1; i <= 22; i++) {
    const t = i / 22;
    prof.push([r + (neck - r) * (1 - (1 - ease(t)) ** soft), (body + (sh - body) * t) * L]);
  }
  const at = (y) => {
    for (let i = 1; i < prof.length; i++)
      if (y <= prof[i][1]) {
        const [a, b] = prof[i - 1],
          [c, d] = prof[i];
        return a + ((c - a) * (y - b)) / (d - b || 1);
      }
    return neck;
  };
  const top = [
    [neck, (1 - lipH - 0.005) * L],
    [neck * lip, (1 - lipH) * L],
    [neck * lip, 0.994 * L],
    [neck * 1.12, L],
    [0, L],
  ];
  const foil = [];
  for (let y = cap; y < 1 - lipH - 0.01; y += 0.02) foil.push([at(y * L) + 0.008, y * L]);
  return {
    r,
    fill,
    prof: [...prof, ...top],
    foil: [...foil, ...top.map(([a, y], i) => [a ? a + 0.008 : 0, i < 2 ? y - 0.006 : y + 0.004])],
  };
}
// Château d'Yquem: measured from photos of the real bottle, [height, half width] as parts of the length
const YQUEM = [
  [0.0021, 0.1174],
  [0.005, 0.1202],
  [0.0092, 0.1228],
  [0.0164, 0.1246],
  [0.027, 0.1258],
  [0.05, 0.1262],
  [0.0875, 0.1266],
  [0.1586, 0.127],
  [0.2297, 0.1278],
  [0.3009, 0.1284],
  [0.45, 0.1287],
  [0.6, 0.1287],
  [0.6138, 0.1286],
  [0.6351, 0.1273],
  [0.6494, 0.1251],
  [0.6636, 0.1213],
  [0.6743, 0.1174],
  [0.6849, 0.1124],
  [0.692, 0.1083],
  [0.6991, 0.1037],
  [0.7063, 0.0985],
  [0.7134, 0.0925],
  [0.7205, 0.0857],
  [0.7276, 0.0782],
  [0.7347, 0.0702],
  [0.7418, 0.0628],
  [0.7489, 0.0577],
  [0.756, 0.0549],
  [0.7632, 0.0536],
  [0.7703, 0.0526],
  [0.7774, 0.0517],
  [0.7859, 0.0503],
  [0.7952, 0.0489],
  [0.8058, 0.0484],
  [0.8158, 0.0482],
  [0.85, 0.0476],
  [0.9, 0.0452],
  [0.95, 0.0445],
  [0.956, 0.046],
  [0.975, 0.0465],
  [0.99, 0.043],
];
// The other real bottles, measured the same way
const REAL = {
  sassicaia: [
    [0.0015, 0.1086],
    [0.006, 0.1161],
    [0.014, 0.1208],
    [0.03, 0.1238],
    [0.06, 0.1248],
    [0.2, 0.1248],
    [0.5, 0.1248],
    [0.5062, 0.1248],
    [0.5123, 0.1248],
    [0.5185, 0.1248],
    [0.5247, 0.1248],
    [0.5308, 0.1247],
    [0.537, 0.1247],
    [0.5431, 0.1247],
    [0.5493, 0.1247],
    [0.5555, 0.1246],
    [0.5616, 0.1246],
    [0.5678, 0.1245],
    [0.574, 0.1244],
    [0.5801, 0.1243],
    [0.5863, 0.1241],
    [0.5924, 0.124],
    [0.5986, 0.1238],
    [0.6048, 0.1235],
    [0.6109, 0.123],
    [0.6171, 0.1224],
    [0.6233, 0.1217],
    [0.6294, 0.1209],
    [0.6356, 0.1198],
    [0.6417, 0.1184],
    [0.6479, 0.1168],
    [0.6541, 0.1147],
    [0.6602, 0.1118],
    [0.6664, 0.1083],
    [0.6726, 0.1045],
    [0.6787, 0.1007],
    [0.6849, 0.0966],
    [0.691, 0.0922],
    [0.6972, 0.0873],
    [0.7034, 0.0819],
    [0.7095, 0.0754],
    [0.7157, 0.0685],
    [0.7219, 0.0616],
    [0.728, 0.0547],
    [0.7342, 0.0497],
    [0.7403, 0.046],
    [0.7465, 0.0447],
    [0.7527, 0.0439],
    [0.7588, 0.0434],
    [0.765, 0.0432],
    [0.7747, 0.0432],
    [0.8292, 0.0429],
    [0.9449, 0.0422],
    [0.9487, 0.0444],
    [0.9862, 0.0438],
    [0.9937, 0.0413],
    [0.9981, 0.0313],
  ],
  romanee: [
    [0.0015, 0.1205],
    [0.006, 0.1288],
    [0.014, 0.1341],
    [0.03, 0.1374],
    [0.06, 0.1385],
    [0.2, 0.1385],
    [0.42, 0.1369],
    [0.4309, 0.1369],
    [0.4418, 0.1367],
    [0.4528, 0.1365],
    [0.4637, 0.1362],
    [0.4746, 0.1356],
    [0.4855, 0.1348],
    [0.4965, 0.1336],
    [0.5074, 0.1324],
    [0.5183, 0.131],
    [0.5292, 0.1293],
    [0.5402, 0.1274],
    [0.5511, 0.1251],
    [0.562, 0.1228],
    [0.5729, 0.1202],
    [0.5839, 0.1174],
    [0.5948, 0.1143],
    [0.6057, 0.1109],
    [0.6166, 0.1073],
    [0.6276, 0.1036],
    [0.6385, 0.0995],
    [0.6494, 0.0955],
    [0.6603, 0.0912],
    [0.6713, 0.0871],
    [0.6822, 0.0827],
    [0.6931, 0.0785],
    [0.704, 0.0744],
    [0.715, 0.0702],
    [0.7259, 0.0662],
    [0.7368, 0.0628],
    [0.7477, 0.0596],
    [0.7587, 0.0569],
    [0.7696, 0.0545],
    [0.7805, 0.0506],
    [0.7885, 0.0479],
    [0.8159, 0.0465],
    [0.8706, 0.0452],
    [0.9439, 0.0452],
    [0.95, 0.0483],
    [0.9774, 0.0472],
    [0.9822, 0.0397],
    [0.9863, 0.0411],
    [0.9945, 0.0404],
    [0.9986, 0.0342],
  ],
  petrus: [
    [0.0015, 0.1078],
    [0.006, 0.1152],
    [0.014, 0.1199],
    [0.03, 0.1229],
    [0.06, 0.1239],
    [0.2, 0.1239],
    [0.42, 0.1231],
    [0.4303, 0.1231],
    [0.4406, 0.1231],
    [0.451, 0.1231],
    [0.4613, 0.1231],
    [0.4716, 0.1231],
    [0.4819, 0.1231],
    [0.4922, 0.1231],
    [0.5026, 0.1228],
    [0.5129, 0.1228],
    [0.5232, 0.1228],
    [0.5335, 0.1228],
    [0.5438, 0.1228],
    [0.5541, 0.1228],
    [0.5645, 0.1228],
    [0.5748, 0.1228],
    [0.5851, 0.1228],
    [0.5954, 0.1228],
    [0.6057, 0.1228],
    [0.6161, 0.1227],
    [0.6264, 0.1225],
    [0.6367, 0.1224],
    [0.647, 0.1218],
    [0.6573, 0.1207],
    [0.6677, 0.1188],
    [0.678, 0.1159],
    [0.6883, 0.112],
    [0.6986, 0.1069],
    [0.7089, 0.1005],
    [0.7192, 0.0928],
    [0.7296, 0.0833],
    [0.7399, 0.0724],
    [0.7502, 0.0616],
    [0.7605, 0.0518],
    [0.7685, 0.0466],
    [0.8003, 0.0452],
    [0.8356, 0.0452],
    [0.9513, 0.043],
    [0.957, 0.0459],
    [0.9838, 0.0438],
    [0.9944, 0.0367],
    [0.9993, 0.0212],
  ],
  margaux: [
    [0.0015, 0.107],
    [0.006, 0.1144],
    [0.014, 0.1191],
    [0.03, 0.122],
    [0.06, 0.123],
    [0.2, 0.123],
    [0.42, 0.123],
    [0.43, 0.123],
    [0.44, 0.123],
    [0.45, 0.123],
    [0.46, 0.123],
    [0.47, 0.123],
    [0.48, 0.123],
    [0.49, 0.123],
    [0.5, 0.123],
    [0.51, 0.123],
    [0.52, 0.123],
    [0.53, 0.123],
    [0.54, 0.123],
    [0.55, 0.123],
    [0.56, 0.123],
    [0.5701, 0.123],
    [0.5801, 0.123],
    [0.5901, 0.123],
    [0.6001, 0.123],
    [0.6101, 0.123],
    [0.6201, 0.123],
    [0.6301, 0.123],
    [0.6401, 0.1229],
    [0.6501, 0.1222],
    [0.6601, 0.1202],
    [0.6701, 0.1173],
    [0.6801, 0.1136],
    [0.6901, 0.1091],
    [0.7001, 0.1033],
    [0.7101, 0.0964],
    [0.7201, 0.0878],
    [0.7301, 0.0777],
    [0.7401, 0.0675],
    [0.7501, 0.0545],
    [0.7581, 0.046],
    [0.8289, 0.0442],
    [0.9369, 0.0437],
    [0.9416, 0.0454],
    [0.9676, 0.0454],
    [0.9735, 0.0425],
    [0.9799, 0.0425],
    [0.9941, 0.0366],
    [0.9988, 0.0248],
  ],
  grange: [
    [0.0015, 0.1031],
    [0.006, 0.1102],
    [0.014, 0.1147],
    [0.03, 0.1176],
    [0.06, 0.1185],
    [0.2, 0.1185],
    [0.42, 0.1182],
    [0.4306, 0.1182],
    [0.4412, 0.1182],
    [0.4517, 0.1182],
    [0.4623, 0.1182],
    [0.4729, 0.1182],
    [0.4835, 0.1182],
    [0.4941, 0.1182],
    [0.5047, 0.1182],
    [0.5152, 0.1182],
    [0.5258, 0.1182],
    [0.5364, 0.1182],
    [0.547, 0.1182],
    [0.5576, 0.1182],
    [0.5682, 0.1182],
    [0.5787, 0.1182],
    [0.5893, 0.1182],
    [0.5999, 0.1182],
    [0.6105, 0.1182],
    [0.6211, 0.1182],
    [0.6317, 0.1182],
    [0.6422, 0.1181],
    [0.6528, 0.1177],
    [0.6634, 0.1167],
    [0.674, 0.1151],
    [0.6846, 0.1127],
    [0.6952, 0.1092],
    [0.7057, 0.1049],
    [0.7163, 0.0994],
    [0.7269, 0.0926],
    [0.7375, 0.0847],
    [0.7481, 0.0746],
    [0.7587, 0.0625],
    [0.7692, 0.0523],
    [0.7772, 0.0477],
    [0.8181, 0.0456],
    [0.9503, 0.0443],
    [0.9544, 0.0463],
    [0.9952, 0.0443],
    [0.9993, 0.0341],
  ],
  montrachet: [
    [0.0015, 0.114],
    [0.006, 0.1218],
    [0.014, 0.1268],
    [0.03, 0.13],
    [0.06, 0.131],
    [0.2, 0.131],
    [0.4, 0.131],
    [0.4091, 0.131],
    [0.4181, 0.131],
    [0.4272, 0.1309],
    [0.4363, 0.1309],
    [0.4453, 0.1307],
    [0.4544, 0.1302],
    [0.4635, 0.1295],
    [0.4726, 0.1287],
    [0.4816, 0.1279],
    [0.4907, 0.1269],
    [0.4998, 0.1259],
    [0.5088, 0.1247],
    [0.5179, 0.1234],
    [0.527, 0.1219],
    [0.536, 0.1204],
    [0.5451, 0.1185],
    [0.5542, 0.1164],
    [0.5633, 0.1141],
    [0.5723, 0.1116],
    [0.5814, 0.1091],
    [0.5905, 0.1064],
    [0.5995, 0.1035],
    [0.6086, 0.1004],
    [0.6177, 0.0972],
    [0.6267, 0.0941],
    [0.6358, 0.0909],
    [0.6449, 0.0875],
    [0.654, 0.0841],
    [0.663, 0.0809],
    [0.6721, 0.0779],
    [0.6812, 0.0751],
    [0.6902, 0.0724],
    [0.6993, 0.0699],
    [0.7084, 0.0675],
    [0.7174, 0.0653],
    [0.7265, 0.0634],
    [0.7356, 0.0615],
    [0.7447, 0.0598],
    [0.7537, 0.0582],
    [0.7628, 0.0568],
    [0.7719, 0.0554],
    [0.7809, 0.0541],
    [0.79, 0.053],
    [0.8016, 0.0511],
    [0.9421, 0.0487],
    [0.9464, 0.0502],
    [0.9803, 0.0487],
    [0.9938, 0.0456],
    [0.9994, 0.0308],
  ],
  corton: [
    [0.0015, 0.1157],
    [0.006, 0.1237],
    [0.014, 0.1287],
    [0.03, 0.1319],
    [0.06, 0.133],
    [0.2, 0.133],
    [0.42, 0.1325],
    [0.4307, 0.1323],
    [0.4414, 0.1323],
    [0.452, 0.1319],
    [0.4627, 0.1312],
    [0.4734, 0.1304],
    [0.4841, 0.1294],
    [0.4948, 0.1281],
    [0.5054, 0.1267],
    [0.5161, 0.1251],
    [0.5268, 0.1232],
    [0.5375, 0.1209],
    [0.5482, 0.1186],
    [0.5589, 0.1159],
    [0.5695, 0.1132],
    [0.5802, 0.11],
    [0.5909, 0.1067],
    [0.6016, 0.1032],
    [0.6123, 0.0993],
    [0.6229, 0.095],
    [0.6336, 0.0913],
    [0.6443, 0.0875],
    [0.655, 0.0836],
    [0.6657, 0.0799],
    [0.6763, 0.0761],
    [0.687, 0.0723],
    [0.6977, 0.0688],
    [0.7084, 0.0658],
    [0.7191, 0.0631],
    [0.7297, 0.0607],
    [0.7404, 0.0585],
    [0.7511, 0.0565],
    [0.7618, 0.0544],
    [0.7725, 0.0515],
    [0.7805, 0.0499],
    [0.8151, 0.0471],
    [0.9488, 0.0457],
    [0.9536, 0.0478],
    [0.9952, 0.0457],
    [0.9993, 0.0346],
  ],
  lesclos: [
    [0.0015, 0.1244],
    [0.006, 0.133],
    [0.014, 0.1384],
    [0.03, 0.1419],
    [0.06, 0.143],
    [0.2, 0.143],
    [0.42, 0.143],
    [0.4329, 0.143],
    [0.4457, 0.1429],
    [0.4586, 0.1423],
    [0.4714, 0.141],
    [0.4843, 0.1395],
    [0.4971, 0.1375],
    [0.51, 0.1354],
    [0.5228, 0.1328],
    [0.5357, 0.1299],
    [0.5486, 0.1266],
    [0.5614, 0.123],
    [0.5743, 0.119],
    [0.5871, 0.1147],
    [0.6, 0.11],
    [0.6128, 0.1049],
    [0.6257, 0.0996],
    [0.6385, 0.094],
    [0.6514, 0.0886],
    [0.6643, 0.0837],
    [0.6771, 0.0791],
    [0.69, 0.0747],
    [0.7028, 0.0706],
    [0.7157, 0.067],
    [0.7285, 0.0636],
    [0.7414, 0.0607],
    [0.7542, 0.0581],
    [0.7671, 0.0557],
    [0.78, 0.0535],
    [0.7928, 0.0519],
    [0.8057, 0.0505],
    [0.8185, 0.0494],
    [0.8314, 0.0483],
    [0.8442, 0.0465],
    [0.8522, 0.0455],
    [0.9007, 0.0448],
    [0.9231, 0.0455],
    [0.9418, 0.0478],
    [0.9716, 0.0481],
    [0.9881, 0.0448],
    [0.9955, 0.0358],
    [0.9993, 0.0224],
  ],
  perignon: [
    [0.0015, 0.1363],
    [0.006, 0.1457],
    [0.014, 0.1516],
    [0.03, 0.1554],
    [0.06, 0.1566],
    [0.2, 0.1566],
    [0.42, 0.1509],
    [0.4281, 0.1498],
    [0.4362, 0.1483],
    [0.4444, 0.1466],
    [0.4525, 0.1449],
    [0.4606, 0.143],
    [0.4687, 0.1411],
    [0.4768, 0.1389],
    [0.485, 0.1365],
    [0.4931, 0.1339],
    [0.5012, 0.131],
    [0.5093, 0.1279],
    [0.5174, 0.1245],
    [0.5256, 0.1211],
    [0.5337, 0.1177],
    [0.5418, 0.1141],
    [0.5499, 0.1104],
    [0.558, 0.1068],
    [0.5662, 0.1031],
    [0.5743, 0.0993],
    [0.5824, 0.0956],
    [0.5905, 0.0919],
    [0.5986, 0.0883],
    [0.6068, 0.0848],
    [0.6149, 0.0814],
    [0.623, 0.0781],
    [0.6311, 0.075],
    [0.6392, 0.0721],
    [0.6474, 0.0691],
    [0.6555, 0.0666],
    [0.6636, 0.0642],
    [0.6717, 0.0621],
    [0.6798, 0.0597],
    [0.688, 0.0555],
    [0.696, 0.0522],
    [0.7376, 0.0476],
    [0.8037, 0.0443],
    [0.8764, 0.0476],
    [0.8883, 0.0542],
    [0.9015, 0.0575],
    [0.9227, 0.0542],
    [0.9359, 0.0496],
    [0.9755, 0.0482],
    [0.9941, 0.041],
    [0.9993, 0.0278],
  ],
  scharzhof: [
    [0.0015, 0.09300000000000001],
    [0.006, 0.103044],
    [0.014, 0.10725439999999999],
    [0.03, 0.1099136],
    [0.06, 0.1108],
    [0.2, 0.1108],
    [0.3392, 0.1108],
    [0.3517, 0.1107],
    [0.3642, 0.1107],
    [0.3767, 0.1106],
    [0.3892, 0.1106],
    [0.4018, 0.1105],
    [0.4143, 0.1102],
    [0.4268, 0.1097],
    [0.4393, 0.1091],
    [0.4518, 0.1082],
    [0.4643, 0.1073],
    [0.4768, 0.1061],
    [0.4894, 0.1043],
    [0.5019, 0.1022],
    [0.5144, 0.0998],
    [0.5269, 0.0973],
    [0.5394, 0.0945],
    [0.5519, 0.0914],
    [0.5645, 0.0879],
    [0.577, 0.0843],
    [0.5895, 0.0807],
    [0.602, 0.077],
    [0.6145, 0.0731],
    [0.627, 0.0692],
    [0.6395, 0.0654],
    [0.6521, 0.062],
    [0.6646, 0.0588],
    [0.6771, 0.0557],
    [0.6896, 0.0528],
    [0.7021, 0.0503],
    [0.7146, 0.0482],
    [0.7272, 0.0465],
    [0.7397, 0.045],
    [0.7522, 0.0438],
    [0.7647, 0.0428],
    [0.7772, 0.0419],
    [0.7897, 0.0413],
    [0.8023, 0.0409],
    [0.8148, 0.0407],
    [0.9024, 0.0407],
    [0.9474, 0.041],
    [0.9524, 0.0426],
    [0.9887, 0.0419],
    [0.9956, 0.0375],
    [1.0, 0.0263],
  ],
};
function outlined(out, cap, fill) {
  const i = out.findIndex((p) => p[0] >= cap),
    [a, b] = [out[i - 1], out[i]],
    cut = [cap, a[1] + ((b[1] - a[1]) * (cap - a[0])) / (b[0] - a[0] || 1)];
  const at = ([y, a]) => [a * L, y * L],
    top = [
      [0.034 * L, L],
      [0, L],
    ];
  return {
    r: Math.max(...out.map((p) => p[1])) * L,
    fill,
    prof: [[0, 0], [out[0][1] * 0.92 * L, 0], ...out.map(at), ...top],
    foil: [cut, ...out.filter((p) => p[0] > cap + 0.001)]
      .map(at)
      .concat(top)
      .map(([a, y]) => [a ? a + 0.007 : 0, y + (y > 0.82 * L ? 0.004 : 0)]),
  };
}
export const SHAPES = {
  bordeaux: {
    r: 0.121 * L,
    fill: 0.765,
    prof: [[0, 0], [0.09 * L, 0], ...OUT.map(([a, y]) => [a * L, y * L]), [0.034 * L, L], [0, L]],
    foil: [
      [0.0478 * L, 0.7936 * L],
      ...OUT.filter(([, y]) => y > 0.7936).map(([a, y]) => [a * L + 0.008, y * L + 0.003]),
      [0.034 * L, L + 0.005],
      [0, L + 0.005],
    ],
  },
  yquem: outlined(YQUEM, 0.8158, 0.756),
  sassicaia: outlined(REAL.sassicaia, 0.827, 0.79),
  romanee: outlined(REAL.romanee, 0.811, 0.775),
  petrus: outlined(REAL.petrus, 0.833, 0.785),
  margaux: outlined(REAL.margaux, 0.83, 0.775),
  grange: outlined(REAL.grange, 0.817, 0.787),
  montrachet: outlined(REAL.montrachet, 0.8016, 0.757),
  corton: outlined(REAL.corton, 0.812, 0.77),
  lesclos: outlined(REAL.lesclos, 0.9005, 0.8),
  perignon: outlined(REAL.perignon, 0.696, 0.72),
  scharzhof: outlined(REAL.scharzhof, 0.815, 0.793),
  burgundy: sloped(0.43, 0.47, 0.8, 0.13, 1.2, 0.035, 0.8, 0.778),
  champagne: sloped(0.455, 0.45, 0.8, 0.142, 1.3, 0.05, 0.68, 0.74, 1.15),
  flute: sloped(0.372, 0.43, 0.9, 0.128, 1.16, 0.03, 0.84, 0.822, 1.05),
};

// ---------- drawings for the labels: g, middle x, bottom y, ink, accent. About 460 wide and 190 tall.
const line = (g, pts) => {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
};
const disc = (g, x, y, r, fill) => {
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  fill ? g.fill() : g.stroke();
};
const ART = {
  cypresses(g, c, y, ink, acc) {
    g.fillStyle = "#2f3a2a";
    for (let i = -5; i <= 5; i++) {
      if (!i) continue;
      const a = Math.abs(i),
        h = 44 + a * 26,
        x = c + Math.sign(i) * (18 + a * a * 5.6 + a * 14),
        w = 7 + a * 2.4;
      g.beginPath();
      g.moveTo(x, y - h);
      g.bezierCurveTo(x + w * 1.5, y - h * 0.45, x + w, y - 4, x, y);
      g.bezierCurveTo(x - w, y - 4, x - w * 1.5, y - h * 0.45, x, y - h);
      g.fill();
    }
    g.strokeStyle = acc;
    line(g, [
      [c - 300, y + 5],
      [c + 300, y + 5],
    ]);
  },
  rows(g, c, y, ink, acc) {
    // vineyard rows that run to one point, under a low sun
    g.fillStyle = acc;
    g.save();
    g.beginPath();
    g.rect(c - 300, y - 260, 600, 142);
    g.clip();
    disc(g, c, y - 118, 62, 1);
    g.restore();
    g.strokeStyle = ink;
    line(g, [
      [c - 270, y - 118],
      [c + 270, y - 118],
    ]);
    for (let i = -7; i <= 7; i++)
      line(g, [
        [c + i * 15, y - 112],
        [c + i * 40, y],
      ]);
  },
  clay(g, c, y, ink) {
    // the round hill of blue clay
    g.lineWidth = 5;
    for (let i = 0; i < 7; i++) {
      g.strokeStyle = i < 3 ? "#3f5873" : ink;
      g.beginPath();
      g.ellipse(c, y, 40 + i * 34, 28 + i * 24, 0, Math.PI, 2 * Math.PI);
      g.stroke();
    }
  },
  river(g, c, y, ink, acc) {
    // the moon over the Gironde
    g.fillStyle = acc;
    disc(g, c, y - 128, 44, 1);
    g.strokeStyle = ink;
    for (let r = 0; r < 4; r++) {
      g.beginPath();
      for (let x = -210 + r * 34; x <= 210 - r * 34; x += 4) {
        const h = y - 52 + r * 17 + Math.sin(x * 0.06 + r * 2) * 5;
        x == -210 + r * 34 ? g.moveTo(c + x, h) : g.lineTo(c + x, h);
      }
      g.stroke();
    }
  },
  range(g, c, y, ink, acc) {
    // red ranges
    [
      [0.45, 0, 150],
      [0.7, 60, 110],
      [1, -40, 66],
    ].forEach(([al, dx, h]) => {
      g.globalAlpha = al;
      g.fillStyle = acc;
      g.beginPath();
      g.moveTo(c - 280, y);
      for (let x = -280; x <= 280; x += 10)
        g.lineTo(c + x, y - h * (0.55 + 0.45 * Math.cos((x + dx) * 0.017)) * (1 - (x / 300) ** 2));
      g.lineTo(c + 280, y);
      g.fill();
    });
    g.globalAlpha = 1;
  },
  slope(g, c, y, ink, acc) {
    // terraces on the hill, sun at the shoulder
    g.fillStyle = acc;
    disc(g, c + 96, y - 146, 36, 1);
    g.strokeStyle = ink;
    for (let i = 0; i < 8; i++)
      line(g, [
        [c - 260 + i * 10, y - i * 14],
        [c - 20, y - 26 - i * 17],
        [c + 260 - i * 26, y - i * 11],
      ]);
  },
  wood(g, c, y, ink, acc) {
    // the hill of Corton with its cap of trees
    g.strokeStyle = ink;
    g.beginPath();
    g.moveTo(c - 270, y);
    g.bezierCurveTo(c - 130, y - 14, c - 120, y - 112, c, y - 114);
    g.bezierCurveTo(c + 120, y - 112, c + 130, y - 14, c + 270, y);
    g.stroke();
    g.fillStyle = "#46553a";
    for (let i = -5; i <= 5; i++) disc(g, c + i * 17, y - 122 + i * i * 0.9, 17 - Math.abs(i), 1);
    g.strokeStyle = acc;
    for (let i = 0; i < 4; i++)
      line(g, [
        [c - 110 - i * 26, y - 62 + i * 18],
        [c + 110 + i * 26, y - 62 + i * 18],
      ]);
  },
  slate(g, c, y, ink, acc) {
    // the steep slate slope above the river
    g.fillStyle = ink;
    for (let r = 0; r < 6; r++)
      for (let i = 0; i <= r; i++) {
        g.globalAlpha = 0.55 + ((r * 3 + i * 5) % 4) * 0.14;
        g.fillRect(c - 170 + i * 62 + (5 - r) * 2, y - 178 + r * 30, 56, 24);
      }
    g.globalAlpha = 1;
    g.strokeStyle = acc;
    g.lineWidth = 6;
    line(g, [
      [c - 230, y + 12],
      [c + 230, y + 12],
    ]);
  },
  mist(g, c, y, ink, acc) {
    // morning mist in front of the autumn sun
    g.fillStyle = acc;
    disc(g, c, y - 96, 92, 1);
    g.fillStyle = "#f7f1df";
    for (let i = 0; i < 6; i++) g.fillRect(c - 140, y - 92 + i * 17, 280, 3 + i * 2.2);
  },
  shell(g, c, y, ink, acc) {
    // a fossil from the chalk
    g.strokeStyle = ink;
    g.lineWidth = 6;
    g.beginPath();
    for (let t = 0; t < 17; t += 0.08) {
      const r = 5 * Math.exp(t * 0.172),
        X = c + Math.cos(t) * r,
        Y = y - 92 + Math.sin(t) * r;
      t ? g.lineTo(X, Y) : g.moveTo(X, Y);
    }
    g.stroke();
    g.lineWidth = 3;
    g.strokeStyle = acc;
    for (let t = 10.8; t < 17; t += 0.3) {
      const a = 5 * Math.exp((t - 6.283) * 0.172) + 4,
        b = 5 * Math.exp(t * 0.172) - 4;
      line(g, [
        [c + Math.cos(t) * a, y - 92 + Math.sin(t) * a],
        [c + Math.cos(t) * b, y - 92 + Math.sin(t) * b],
      ]);
    }
  },
  stars(g, c, y, ink, acc) {
    // bubbles that rise and turn into stars
    g.fillStyle = acc;
    g.strokeStyle = acc;
    for (let i = 0; i < 30; i++) {
      const u = i / 29,
        x = c + Math.sin(i * 2.4) * (24 + u * 190),
        Y = y - u * 205,
        r = 3 + ((i * 7) % 5) * 1.5 * (1 - u * 0.3);
      if (u < 0.55) disc(g, x, Y, r + 1.5);
      else {
        g.beginPath();
        for (let k = 0; k < 8; k++) {
          const q = (k * Math.PI) / 4,
            R = k % 2 ? r * 0.7 : r * 2.4;
          g.lineTo(x + Math.cos(q) * R, Y + Math.sin(q) * R);
        }
        g.fill();
      }
    }
  },
};

const sheet = (w, h) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = Math.round(h);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return { c, map };
};
const SERIF = '"Instrument Serif", serif',
  SANS = "Geist, sans-serif";
function grain(g, W, H, dark) {
  for (let i = 0; i < 2600; i++) {
    g.fillStyle =
      i % 2 ? (dark ? "rgba(255,240,200,.02)" : "rgba(90,70,50,.05)") : "rgba(255,255,255,.05)";
    g.fillRect((i * 97.3) % W, (i * 61.7) % H, 2, 1.5);
  }
}
function print(w, c) {
  const g = c.getContext("2d"),
    W = c.width,
    H = c.height,
    m = W / 2,
    ink = w.ink ?? "#231a17",
    acc = w.acc ?? "#7d2234";
  g.fillStyle = w.paper ?? "#f0ebdf";
  g.fillRect(0, 0, W, H);
  grain(g, W, H, w.paper === "#1c1a17");
  if (w.classic) return classic(w, g, W, H, ink, acc);
  if (w.frame) {
    g.strokeStyle = acc;
    g.lineWidth = 4;
    g.strokeRect(34, 34, W - 68, H - 68);
    g.lineWidth = 1.5;
    g.strokeRect(48, 48, W - 96, H - 96);
  }
  const fit = (t, font, max, most) => {
    g.font = font(100);
    return Math.min(most, (max / g.measureText(t).width) * 100);
  };
  const zoom = w.name.length > 1 ? 1.2 : 1.4,
    art = 215 * zoom;
  const big = Math.min(
      (H - art - 560) / 0.84 / w.name.length,
      ...w.name.map((t) => fit(t, (n) => `400 ${n}px ${SERIF}`, W - 170, 260)),
    ),
    step = big * 0.84;
  const maker = w.producer.toUpperCase();
  g.letterSpacing = "6px";
  const small = fit(maker, (n) => `600 ${n}px ${SANS}`, W - 170, 50);
  g.letterSpacing = "0px";
  // drawing, name, maker, year, place: spread over the height that is left
  const tall = art + step * w.name.length + big * 0.1 + 70 + 110 + 60,
    gap = Math.max(12, (H - tall - 150) / 3.6);
  let y = 70 + gap * 0.3 + art;
  g.lineWidth = 3;
  g.lineCap = g.lineJoin = "round";
  g.save();
  g.translate(m, y);
  g.scale(zoom, zoom);
  ART[w.art](g, 0, 0, ink, acc);
  g.restore();
  g.textAlign = "center";
  const text = (t, y, font, col, sp = 0) => {
    g.font = font;
    g.fillStyle = col;
    g.letterSpacing = sp + "px";
    g.fillText(t, m + sp / 2, y);
  };
  y += gap;
  for (const t of w.name) text(t, (y += step), `400 ${big}px ${SERIF}`, ink, -1);
  text(maker, (y += gap * 0.5 + 70 + big * 0.1), `600 ${small}px ${SANS}`, w.text ?? acc, 6);
  text(w.year, (y += gap * 0.8 + 104), `400 122px ${SERIF}`, ink, 3);
  text(w.place, (y += gap * 0.5 + 60), `500 44px ${SANS}`, w.soft ?? "#6a5a4c", 1);
}
function classic(w, g, W, H, ink, acc) {
  const m = W / 2,
    text = (t, y, font, col, sp = 0) => {
      g.font = font;
      g.fillStyle = col;
      g.letterSpacing = sp + "px";
      g.fillText(t, m + sp / 2, y);
    };
  g.strokeStyle = ink;
  for (const [o, l] of [
    [0.06, 5],
    [0.082, 1.6],
  ])
    for (const y of [o * H, H - o * H]) {
      g.lineWidth = l;
      line(g, [
        [0, y],
        [W, y],
      ]);
    }
  g.save();
  g.translate(m, H * 0.36);
  g.scale(0.86, 0.86);
  g.lineCap = "round";
  ART[w.art](g, 0, 0, ink, acc);
  g.restore();
  g.textAlign = "center";
  g.font = `italic 400 100px ${SERIF}`;
  const big = Math.min(150, ((W - 150) / g.measureText(w.name[0]).width) * 100);
  text(w.name[0], H * 0.57, `italic 400 ${big}px ${SERIF}`, ink);
  text(w.producer.toUpperCase(), H * 0.68, `600 34px ${SANS}`, acc, 9);
  text(w.year, H * 0.83, `400 84px ${SERIF}`, ink, 4);
  g.lineWidth = 2;
  for (const d of [-1, 1])
    line(g, [
      [m + d * 120, H * 0.8],
      [m + d * 300, H * 0.8],
    ]);
}
function printBack(c) {
  const b = c.getContext("2d");
  b.fillStyle = "#f0ebdf";
  b.fillRect(0, 0, 640, 480);
  b.strokeStyle = "#7d2234";
  b.lineWidth = 2;
  b.strokeRect(24, 24, 592, 432);
  b.textAlign = "center";
  b.fillStyle = "#2a1e19";
  b.font = `400 74px ${SERIF}`;
  b.fillText("When should you", 320, 170);
  b.fillText("open me?", 320, 246);
  b.fillStyle = "#7d2234";
  b.font = `500 34px ${SANS}`;
  b.fillText("CELLR knows.", 320, 350);
}
export const fonts = () =>
  Promise.race([
    Promise.all(
      [
        '400 60px "Instrument Serif"',
        'italic 400 60px "Instrument Serif"',
        "600 30px Geist",
        "500 30px Geist",
      ].map((f) => document.fonts.load(f, "Château")),
    ),
    new Promise((r) => setTimeout(r, 2500)),
  ]).catch(() => {});

// the logo in the glass at the foot of every bottle, under the arch of the punt, as in the app's own pictures
const feet = {};
function engraving(logo, col = "#e9bf6a", real) {
  if (feet[col + real]) return feet[col + real];
  const foot = (feet[col + real] = sheet(1080, 540)),
    g = foot.c.getContext("2d"),
    arch = g.createLinearGradient(0, 30, 0, 520);
  arch.addColorStop(0, "rgba(255,226,190,.4)");
  arch.addColorStop(1, "rgba(255,226,190,0)");
  if (!real) {
    g.strokeStyle = arch;
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(110, 520);
    g.bezierCurveTo(290, 440, 310, 34, 540, 34);
    g.bezierCurveTo(770, 34, 790, 440, 970, 520);
    g.stroke();
  } // the rendered glass has a real punt
  const h = 350,
    wd = (h * logo.width) / logo.height,
    t = document.createElement("canvas");
  t.width = 240;
  t.height = h + 20;
  const x = t.getContext("2d");
  for (let i = 0; i < 8; i++)
    x.drawImage(
      logo,
      120 - wd / 2 + Math.cos(i * 0.785) * 2.2,
      10 + Math.sin(i * 0.785) * 2.2,
      wd,
      h,
    ); // a little bolder, so that it reads when small
  x.globalCompositeOperation = "source-in";
  x.fillStyle = col;
  x.fillRect(0, 0, 240, h + 20);
  g.shadowColor = col == "#5a3408" ? "rgba(255,240,200,.75)" : "rgba(20,4,0,.7)";
  g.shadowBlur = col == "#5a3408" ? 5 : 10;
  g.shadowOffsetY = 3;
  g.drawImage(t, 420, 92);
  foot.map.needsUpdate = true;
  return foot;
}

// a flat picture laid round a cylinder so that it looks the same as the picture when seen from the front
function wrap(geo, half) {
  const p = geo.attributes.position,
    uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setX(i, 0.5 + p.getX(i) / half / 2);
  return geo;
}

// Glass you can see into. A path tracer worked out how light runs through the glass, the wine and the punt of each
// bottle; its picture is stored flat (side to side, foot to top). A round bottle looks the same from every side, so the
// picture is read by where the surface faces, not by where it is on the bottle.
const looks = {};
/** Loads the pictures of these wines. Every picture is an address. */
export const glassReady = (wines) =>
  Promise.all(
    [...new Set(wines.flatMap((w) => [w.look, w.picture, w.capsule, w.neckPicture]))]
      .filter(Boolean)
      .map(async (n) => {
        const img = new Image();
        img.src = n;
        await img.decode().catch(() => {});
        const t = (looks[n] = new THREE.Texture(img));
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 16;
        t.wrapS = wines.some((w) => w.capsule == n)
          ? THREE.RepeatWrapping
          : THREE.ClampToEdgeWrapping;
        t.needsUpdate = true;
      }),
  );
function lookThrough(glass, w, wine) {
  glass.envMapIntensity = w.clear ? 0.42 : 0.75;
  if (w.clear) {
    glass.clearcoat = 0.45;
    glass.specularIntensity = 0.5;
  }
  glass.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uLit: wine.uLit, uLook: { value: looks[w.look] } });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vUp; varying vec3 vAxis;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvUp = position.y; vAxis = normalize(normalMatrix * vec3(0., 1., 0.));",
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying float vUp; varying vec3 vAxis; uniform sampler2D uLook; uniform float uLit;",
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        vec3 ax = normalize(vAxis), side = normalize(cross(ax, normalize(vViewPosition)) + vec3(1e-5, 0., 0.)), flat_ = normal - ax * dot(normal, ax);
        float across = dot(normalize(flat_ + side * 1e-5), side);
        totalEmissiveRadiance += uLit * 1.15 * texture2D(uLook, vec2(clamp(across * .5 + .5, .004, .996), clamp(vUp / ${L.toFixed(2)}, .002, .998))).rgb;`,
      );
  };
}

/** A 3D bottle of one of the WINES. Call after fonts(); `logo` is the loaded image of the CELLR glass. */
export function makeBottle(w, logo, open) {
  // open: where the cork comes out, as a part of the length
  const sh = SHAPES[w.shape],
    R = sh.r + 0.004,
    half = w.wide ?? 0.855,
    group = new THREE.Group(),
    body = new THREE.Group();
  group.add(body);
  body.position.y = -L / 2;
  const mk = (geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    body.add(m);
    return m;
  };
  // Light through the wine: brightest where the glass faces you, up to the level the bottle is filled to.
  const wine = {
    uWine: { value: new THREE.Color(w.wine ?? "#b30a1e") },
    uLit: { value: w.lit ?? 0.1 },
    uEmpty: { value: new THREE.Color(w.empty ?? w.glass) },
    uNeck: {
      value: w.empty ? new THREE.Vector3(0.34, 0.3, 0.22) : new THREE.Vector3(0.1, 0.13, 0.045),
    },
  };
  const glass = paint(w.look ? "#000" : w.glass),
    level = sh.fill * L;
  if (w.look) {
    wine.uLit.value = w.lit = 1;
    lookThrough(glass, w, wine);
  } else
    glass.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, wine);
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vUp;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvUp = position.y;");
      s.fragmentShader = s.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying float vUp; uniform vec3 uWine, uEmpty, uNeck; uniform float uLit;",
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
        float inWine = smoothstep(${(level + 0.012).toFixed(3)}, ${(level - 0.012).toFixed(3)}, vUp);
        ${w.empty ? "diffuseColor.rgb = mix(uEmpty, diffuseColor.rgb, inWine);" : ""}`,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
        float facing = abs(dot(normal, normalize(vViewPosition)));
        diffuseColor.rgb *= mix(.28, 1., smoothstep(0., .8, facing));
        float candle = exp(-pow((vUp - ${(level - 0.62).toFixed(3)}) / .75, 2.)) * pow(facing, 1.7) + .1 * facing;
        totalEmissiveRadiance += uLit * (uWine * candle * inWine * 1.9 + uNeck * pow(facing, 2.) * (1. - inWine) * .9
          + uWine * 1.6 * exp(-pow((vUp - ${level.toFixed(3)}) / .014, 2.)) * facing);`,
        );
    };
  glass.customProgramCacheKey = () => w.shape + (w.look ?? "");
  const below = (pts, y) => {
    const i = pts.findIndex((p) => p[1] > y),
      [a, b] = pts[i - 1],
      [c, d] = pts[i];
    return [...pts.slice(0, i), [a + ((c - a) * (y - b)) / (d - b || 1), y]];
  };
  mk(lathe(open ? below(sh.prof, open * L) : sh.prof, 80), glass);
  const foil = foilMat.clone(),
    two = Array.isArray(w.foil);
  foil.color.set(two ? "#fff" : w.foil);
  const from = (w.cap ?? 0) * L,
    pts = w.cap
      ? [[sh.foil.find((p) => p[1] >= from)[0], from], ...sh.foil.filter((p) => p[1] > from + 0.01)]
      : sh.foil,
    capsule = lathe(pts, 56);
  if (two) {
    // bright bands at the top and the foot of the capsule, a darker middle
    const c = sheet(8, 256),
      g = c.c.getContext("2d"),
      uv = capsule.attributes.uv,
      p = capsule.attributes.position;
    g.fillStyle = w.foil[0];
    g.fillRect(0, 0, 8, 256);
    g.fillStyle = w.foil[1];
    g.fillRect(0, 74, 8, 142);
    g.fillStyle = "rgba(40,24,0,.5)";
    g.fillRect(0, 72, 8, 3);
    g.fillRect(0, 215, 8, 2);
    for (let i = 0; i < p.count; i++)
      uv.setY(i, clamp((p.getY(i) - from) / (L - from), 0.003, 0.997));
    foil.map = c.map;
    foil.roughness = 0.42;
    foil.metalness = 0.45;
  }
  if (w.capsule) {
    // a picture that goes all the way round, its middle at the front
    const uv = capsule.attributes.uv,
      p = capsule.attributes.position,
      low = sh.foil[0][1];
    for (let i = 0; i < p.count; i++)
      uv.setXY(i, uv.getX(i) + 0.5, clamp((p.getY(i) - low) / (L - low), 0.002, 0.998));
    foil.map = looks[w.capsule];
    foil.roughness = 0.46;
    foil.metalness = 0.35;
  }
  let cork = null;
  if (open) {
    // the head of the cork, still in its foil, is a part of its own; under it an open neck
    const y0 = open * L,
      low = sh.foil[0][1],
      part = (list, mat) => {
        const g = lathe(list, 56),
          uv = g.attributes.uv,
          p = g.attributes.position;
        for (let i = 0; i < p.count; i++)
          uv.setXY(i, uv.getX(i) + 0.5, clamp((p.getY(i) - low) / (L - low), 0.002, 0.998));
        return new THREE.Mesh(g, mat);
      };
    const lower = below(pts, y0),
      edge = lower[lower.length - 1],
      mid = (y0 + L) / 2;
    body.add(part(lower, foil));
    const lip = mk(
      new THREE.TorusGeometry(edge[0] * 0.84, edge[0] * 0.15, 14, 48),
      paint("#2a3016"),
    );
    lip.rotation.x = Math.PI / 2;
    lip.position.y = y0;
    const hole = mk(
      new THREE.CircleGeometry(edge[0] * 0.8, 40),
      new THREE.MeshBasicMaterial({ color: "#0a0b06" }),
    );
    hole.rotation.x = -Math.PI / 2;
    hole.position.y = y0 + 0.004;
    cork = new THREE.Group();
    const head = part([edge, ...pts.filter((p) => p[1] > y0)], foil),
      wood = new THREE.MeshStandardMaterial({
        color: "#c79a63",
        roughness: 0.9,
        envMapIntensity: 0.7,
      });
    head.position.y = -mid;
    const shaft = new THREE.Mesh(
      lathe(
        [
          [0, -0.2],
          [edge[0] * 0.84, -0.2],
          [edge[0] * 0.8, -0.12],
          [edge[0] * 0.68, 0.02],
          [edge[0] * 0.68, 0.1],
        ],
        32,
      ),
      wood,
    );
    shaft.position.y = y0 - mid;
    cork.add(head, shaft);
    cork.userData.home = mid - L / 2;
    cork.position.y = cork.userData.home;
    group.add(cork);
  } else mk(capsule, foil);
  const sticker = (map, h, y, half) => {
    const a = Math.asin(half),
      m = mk(
        wrap(new THREE.CylinderGeometry(R, R, h, 48, 1, true, -a, 2 * a), R * half),
        new THREE.MeshStandardMaterial({ map, roughness: 0.85, envMapIntensity: 0.5 }),
      );
    m.position.y = y;
    return m;
  };
  const LH = (w.label[1] - w.label[0]) * L,
    LY = ((w.label[1] + w.label[0]) / 2) * L;
  const front = w.picture ? { map: looks[w.picture] } : sheet(900, (900 * LH) / (2 * half * R));
  if (!w.picture) print(w, front.c);
  const label = sticker(front.map, LH, LY, half).material;
  label.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <map_fragment>",
      "vec2 ax = dFdx(vMapUv), ay = dFdy(vMapUv); diffuseColor *= (texture2D(map, vMapUv + ax * .125 + ay * .375, -1.) + texture2D(map, vMapUv - ax * .375 + ay * .125, -1.) + texture2D(map, vMapUv - ax * .125 - ay * .375, -1.) + texture2D(map, vMapUv + ax * .375 - ay * .125, -1.)) / 4.;",
    );
  }; // small print stays sharp: four finer looks at the picture for every dot
  if (w.back) {
    const b = sheet(640, 480);
    printBack(b.c);
    const m = mk(
      new THREE.CylinderGeometry(R, R, 0.72, 40, 1, true, Math.PI - 0.85, 1.7),
      new THREE.MeshStandardMaterial({ map: b.map, roughness: 0.85, envMapIntensity: 0.5 }),
    );
    m.position.y = LY;
  } // for whoever turns the bottle round
  if (w.neck) {
    // the small label on the slope (or letters moulded in the glass): it follows the outline of the bottle
    const [lo, hi, hw] = w.neck.map((v) => v * L),
      at = (y) => {
        const q = sh.prof,
          i = q.findIndex((p) => p[1] >= y),
          [a, b] = q[i - 1],
          [c, d] = q[i];
        return a + ((c - a) * (y - b)) / (d - b || 1);
      };
    const pts = Array.from({ length: 25 }, (_, i) => {
        const y = lo + ((hi - lo) * i) / 24;
        return new THREE.Vector2(at(y) + 0.006, y);
      }),
      a = Math.asin(Math.min(0.995, hw / pts[24].x));
    const geo = new THREE.LatheGeometry(pts, 48, -a, 2 * a),
      p = geo.attributes.position,
      uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++)
      uv.setXY(i, 0.5 + p.getX(i) / hw / 2, (p.getY(i) - lo) / (hi - lo));
    mk(
      geo,
      new THREE.MeshStandardMaterial({
        map: looks[w.neckPicture],
        roughness: 0.85,
        envMapIntensity: 0.5,
        depthWrite: false,
      }),
    );
  }
  const room = w.label[0] * L,
    k = w.signY ? 1 : Math.min(1, (room * 0.7) / 0.253); // the logo fits in the glass under the label
  const sign = sticker(
    engraving(logo, w.sign, true).map,
    0.39 * k,
    w.signY ? w.signY * L : Math.min(0.276, room * 0.52),
    0.78 * k,
  );
  sign.material.depthWrite = false;
  sign.material.envMapIntensity = 0.8;
  const mats = body.children.map((m) => m.material);
  mats.forEach((m) => {
    m.transparent = true;
    m.userData.c = m.color.clone();
    m.userData.e = m.envMapIntensity;
  });
  // seen: 0..1 opacity; bright: 0..1 how much light it gets
  return {
    group,
    cork,
    mouth: (open ?? 1) * L - L / 2,
    wine,
    LH,
    LY,
    r: sh.r,
    show(seen, bright) {
      group.visible = seen > 0.01;
      mats.forEach((m) => {
        m.opacity = seen;
        m.color.copy(m.userData.c).multiplyScalar(bright);
        m.envMapIntensity = m.userData.e * bright;
      });
    },
  };
}

/** The room the glass reflects: panes of [width, height, x, y, z, colour, strength]. */
export function light(renderer, scene, panes) {
  const room = new THREE.Scene();
  room.background = new THREE.Color("#1a0b10");
  for (const [w, h, x, y, z, c, k] of panes) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: 2 }),
    );
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  }
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(room, 0.015).texture;
}
