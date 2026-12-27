import { Mesh, PlaneGeometry, Scene } from 'three';
import type { LabStart } from '../open/lab';
import { labCamera } from '../open/lab';
import { signAtlas, SIGNS, type PlaceId } from '../open/signs';
import { plainSky } from '../open/stub';
import { plain } from '../world/kit';

/**
 * A place's signs in rows, faces toward the camera: `/?lab=signs&place=siwa`. `atlas=1` shows
 * the whole atlas on one flat board instead. `stats()` gives the count of missing glyphs and
 * unshaped Arabic texts (0 where the machine has an Arabic font); the list is printed to the console.
 */
const start: LabStart = ({ stage, input, params, own }) => {
  const scene = new Scene();
  plainSky(scene, { sky: 0xc4ccd4, sun: 0xfff2e0, reach: 12, from: [4, 10, -8] });
  const ground = new Mesh(new PlaneGeometry(60, 60).rotateX(-Math.PI / 2), plain(0x9a958c, 0.95));
  ground.receiveShadow = true;
  scene.add(ground);
  const place = (params.get('place') ?? 'siwa') as PlaceId;
  const atlas = signAtlas(SIGNS[place] ? place : 'siwa', own);
  const missing = atlas.missingGlyphs();
  if (missing.length) console.warn('signs: missing', missing);
  if (params.get('atlas') === '1') {
    const w = 8;
    const board = new Mesh(own.add(new PlaneGeometry(w, (w * atlas.layout.height) / atlas.layout.width).rotateY(Math.PI)), own.add(plain(0xffffff, 0.8, 0, { map: atlas.texture })));
    board.position.set(0, 3, 0);
    scene.add(board);
  } else {
    // Rows of boards, the widest at the back, each at eye height.
    let x = 0;
    let row = 0;
    const rowWidth = 9;
    for (const s of atlas.layout.signs) {
      if (x + s.spec.width > rowWidth) { x = 0; row++; }
      const g = atlas.board(s.spec.id, { posts: s.spec.style === 'road' || s.spec.style === 'warning' || s.spec.style === 'street' ? 1.2 : 1.4 });
      g.position.set(rowWidth / 2 - x - s.spec.width / 2, 0, row * 3);
      scene.add(g);
      x += s.spec.width + 0.4;
    }
  }
  stage.show(scene, { exposure: 1, bloom: 0.1, vignette: 0.15 }, 100);
  stage.sky(scene, [0, 3, 0]);
  const fly = labCamera({ stage, input, params }, [0, 1.8, -7], [0, 1.6, 0]);
  return { update: (dt) => fly(dt), stats: () => ({ signs: atlas.layout.signs.length, missing: missing.length }) };
};

export default start;
