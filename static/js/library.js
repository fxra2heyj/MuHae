(function () {
  'use strict';
  const MH = window.MH;

  // ---- Likes ----
  MH.liked = new Set();
  MH.loadLikes = async () => {
    const j = await MH.api('/api/muhae/playlist/tracks/fav-01').catch(() => null);
    MH.liked = new Set(((j && j.tracks) || []).map((t) => t.id));
    MH.emit('like');
  };
  MH.toggleLike = async (track, quiet) => {
    if (!track || !track.id) return;
    const was = MH.liked.has(track.id);
    was ? MH.liked.delete(track.id) : MH.liked.add(track.id);        // optimistic: stars flip instantly everywhere
    MH.emit('like');
    const j = await MH.api('/api/muhae/taste/like', { track });
    if (!j.success) {
      was ? MH.liked.add(track.id) : MH.liked.delete(track.id); MH.emit('like');
      return MH.toast('Could not update Liked Music', 'err');
    }
    j.liked ? MH.liked.add(track.id) : MH.liked.delete(track.id);
    MH.emit('like');
    if (!quiet) MH.toast(j.liked ? 'Added to Liked Music' : 'Removed from Liked Music');
    MH.emit('playlists-dirty');
  };

  // ---- Playlists ----
  MH.pls = { local: [], google: [], status: { logged_in: false, user: null } };
  MH.loadPlaylists = async () => {
    const j = await MH.api('/api/muhae/playlists').catch(() => null);
    if (j && j.success !== false) MH.pls = { local: j.local || [], google: j.google || [], status: j.google_status || MH.pls.status };
    MH.emit('playlists');
  };
  MH.plById = (id) => [...MH.pls.local, ...MH.pls.google].find((p) => String(p.id) === String(id));

  // ---- Offline (Cache API + metadata in localStorage) ----
  const CACHE = 'muhae-offline';
  let blobUrl = null;
  MH.offline = {
    supported: !!window.caches,
    meta: () => MH.store.get('dl', {}),
    has: (id) => !!MH.store.get('dl', {})[id],
    list: () => Object.values(MH.store.get('dl', {})).sort((a, b) => b.at - a.at),
    async url(id) {
      if (!this.supported || !this.has(id)) return null;
      const r = await (await caches.open(CACHE)).match('/offline/' + id);
      if (!r) return null;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      return (blobUrl = URL.createObjectURL(await r.blob()));
    },
    async lyrics(id) {
      if (!this.supported || !this.has(id)) return null;
      const r = await (await caches.open(CACHE)).match('/offline-lyrics/' + id);
      return r ? r.json() : null;
    },
    async add(track) {
      if (!this.supported) return MH.toast('Downloads need a secure context (localhost)', 'err');
      if (this.has(track.id)) return MH.toast('Already downloaded');
      MH.toast('Downloading "' + track.title + '"...');
      try {
        // Range request: the stream route replies with matching Content-Length on 206, and Cache.put rejects 206, so re-wrap the blob.
        const r = await fetch(`/api/muhae/stream/${track.id}?quality=${MH.settings.quality}&q=${encodeURIComponent(track.title + ' ' + track.artist)}`, { headers: { Range: 'bytes=0-' } });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const blob = await r.blob(), size = blob.size;
        await (await caches.open(CACHE)).put('/offline/' + track.id, new Response(blob, { headers: { 'Content-Type': blob.type || 'audio/webm' } }));
        if (MH.settings.dlLyrics) {                       // lyrics JSON cached next to the track, used when the network call fails
          const ly = await MH.api('/api/muhae/lyrics', { title: track.title, artist: track.artist, duration: Math.round(track.duration || 0), id: track.id, full: true }).catch(() => null);
          if (ly && ly.lyrics && ly.lyrics.found) await (await caches.open(CACHE)).put('/offline-lyrics/' + track.id, new Response(JSON.stringify(ly)));
        }
        const m = this.meta(); m[track.id] = Object.assign({}, track, { size, at: Date.now() });
        MH.store.set('dl', m);
        MH.toast('Downloaded "' + track.title + '"');
        MH.emit('downloads');
      } catch (e) { MH.toast('Download failed: ' + e.message, 'err'); }
    },
    async remove(id) {
      const m = this.meta(); delete m[id]; MH.store.set('dl', m);
      if (this.supported) { const c = await caches.open(CACHE); await c.delete('/offline/' + id); await c.delete('/offline-lyrics/' + id); }
      MH.emit('downloads');
    },
  };
})();
