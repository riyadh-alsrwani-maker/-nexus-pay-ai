"use strict";

// Posts an approved film to the owner's own Instagram and Facebook page through Meta's Graph API.
// TikTok, Snapchat and X are posted from the owner's phone with the share button: their APIs need an approved developer app first.
const HOST = "https://graph.facebook.com";

function createAdPublisher({ env = process.env, fetch = globalThis.fetch, wait = ms => new Promise(done => setTimeout(done, ms)), tries = 40 } = {}) {
    const token = env.NEXUS_META_PAGE_TOKEN?.trim(), id = value => (/^\d{5,30}$/.test(value?.trim() ?? "") ? value.trim() : null);
    const on = env.NEXUS_AD_PUBLISHING === "true" && token;
    const accounts = { instagram: on ? id(env.NEXUS_INSTAGRAM_ACCOUNT_ID) : null, facebook: on ? id(env.NEXUS_FACEBOOK_PAGE_ID) : null };
    const version = /^v\d{2}\.0$/.test(env.NEXUS_META_API_VERSION ?? "") ? env.NEXUS_META_API_VERSION : "v23.0";

    async function call(path, body) {
        const reply = await fetch(`${HOST}/${version}/${path}`, { method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(60_000),
            headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body && JSON.stringify(body) });
        const data = await reply.json().catch(() => ({}));
        if (!reply.ok || data.error) throw Object.assign(new Error(`Meta ${data.error?.code ?? reply.status}`), { refused: reply.status >= 400 && reply.status < 500 });
        return data;
    }
    // Only the last call makes the post public. If its answer is lost, the post may exist: the caller must not repeat it.
    async function final(path, body) {
        try { return await call(path, body); }
        catch (error) { if (!error.refused) error.uncertain = true; throw error; }
    }
    const send = {
        async instagram({ film, caption }) {
            const { id: box } = await call(`${accounts.instagram}/media`, { media_type: "REELS", video_url: film, caption });
            for (let i = 0; ; i++) {
                const { status_code: state } = await call(`${box}?fields=status_code`);
                if (state === "FINISHED") break;
                if (["ERROR", "EXPIRED"].includes(state) || i >= tries) throw new Error("Meta could not prepare the film");
                await wait(5000);
            }
            return (await final(`${accounts.instagram}/media_publish`, { creation_id: box })).id;
        },
        facebook: async ({ film, caption }) => (await final(`${accounts.facebook}/videos`, { file_url: film, description: caption })).id
    };
    return { channels: () => Object.keys(accounts).filter(name => accounts[name]), publish: (channel, post) => {
        if (!accounts[channel]) throw new Error("Channel is not connected");
        return send[channel](post);
    } };
}
module.exports = { createAdPublisher };
