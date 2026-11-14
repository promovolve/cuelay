// overlay.html entry: the creative JSON is inlined in <script type="application/json" id="cuelay-creative">.
import { connectToParent } from '../protocol/session';
import { mountOverlay } from './overlay';

mountOverlay({
  root: document.body,
  // Parsed inside init, so a missing or broken creative rejects init instead of leaving the player waiting.
  read: () => JSON.parse(document.getElementById('cuelay-creative')?.textContent ?? ''),
  connect: h => connectToParent(h),
});
