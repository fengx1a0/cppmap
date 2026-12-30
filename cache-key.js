// Inlined in both the page and worker. Preserve CP33's public cache name.
function cpmapCachePrefix(eventId, pathname) {
  return eventId === 'CP33' && pathname === '/cpmap/' ?
    'cpmap-' : 'cpmap-' + eventId + '-' + encodeURIComponent(pathname) + '-';
}
