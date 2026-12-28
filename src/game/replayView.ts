import type { View } from '../render/view.ts';
import type { ExpressWorld } from '../sim/express.ts';
import type { World } from '../sim/world.ts';
import { $, el, pop } from './hud.ts';
import { Replay, type Clip, type Recorder } from './replay.ts';

/** Shows the best moments of a game behind its results. */
export class ReplayView {
  private replay: Replay | null = null;
  private box = $('moment');

  constructor(private view: View) {}

  get on() { return !!this.replay; }

  /** `looks` are the customers of an Express shift. */
  start(recorder: Recorder, world: World | ExpressWorld, looks: string[] = []) {
    const clips = recorder.clips();
    if (!clips.length) return;
    this.replay = new Replay(clips, world);
    this.replay.onClip = (clip, i) => {
      this.view.reset(clip.frames[0].world, clip.focus, looks);
      this.caption(clip, i, clips.length);
    };
    document.body.dataset.replay = '';
  }

  stop() {
    this.replay = null;
    this.view.crane = null;
    this.box.hidden = true;
    delete document.body.dataset.replay;
  }

  private caption(clip: Clip, i: number, of: number) {
    this.box.replaceChildren(el('small', '', i ? `Another great moment, ${i + 1} of ${of}` : 'Best moment'), el('b', '', clip.title));
    this.box.hidden = false;
    pop(this.box);
  }

  /** Draw the next picture. `cover` is the panel in front of it. */
  render(dt: number, cover: HTMLElement | null) {
    const { view } = this, s = this.replay!.step(dt), r = cover?.getBoundingClientRect();
    view.menuInset = !r || !r.width ? { left: 0, bottom: 0 } : r.width > innerWidth * 0.7 ? { left: 0, bottom: innerHeight - r.top } : { left: r.right, bottom: 0 };
    view.crane = s.turn + (this.replay!.clip.frames[this.replay!.clip.hit].world.cars[s.focus]?.heading ?? 0);
    view.render(s.before, s.world, s.alpha, s.dt, s.focus, 'chase');
    this.box.classList.toggle('slow', s.slow);
  }
}
