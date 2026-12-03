// LEADERBOARD SETTINGS — paste your links between the quotes.
//
// Microsoft (Power Automate + SharePoint list):
//   SLEIGH_SCORES_URL = the HTTP URL of the "Get scores" flow
//   SLEIGH_SAVE_URL   = the HTTP URL of the "Save score" flow
//
// Google Sheet instead: put the Apps Script /exec link in SLEIGH_SCORES_URL and leave SLEIGH_SAVE_URL empty.
//
// Leave both empty and the game still works, with scores kept on each player's own device.
window.SLEIGH_SCORES_URL = "https://1eaea7117c47ee6dba156d019cbb6e.ad.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/19/workflows/b3463914e60b44af8be2153af6259dfe/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=BCz6c5QcLoloPJbvQ-LUGOVz9h1nM7bw7cuK7Y47kJQ";
window.SLEIGH_SAVE_URL = "https://1eaea7117c47ee6dba156d019cbb6e.ad.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/16/workflows/8bfedcc6cacc45aba77427a14d36d51a/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=BfsycsbdTxfT5EFzspdAEmWgJ-slqAFrJgXyHYQsmkI";
