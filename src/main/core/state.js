// State for the main process. Logic lives in resources/scripts/lib.mjs (shared with
// the scripts Claude runs); this module only picks what the app may call.
import { readState, patchStateFromUi, recordVerified, services, isVerified, dnsOnCloudflare } from '../../../resources/scripts/lib.mjs';

export { readState, patchStateFromUi, recordVerified, services, isVerified, dnsOnCloudflare };

// Services this person chose, from the saved state.
export function chosenServices() {
  return services(readState());
}
