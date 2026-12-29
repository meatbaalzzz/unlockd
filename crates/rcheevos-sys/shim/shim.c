#include "shim.h"

#include "rc_api_runtime.h"
#include "rc_api_user.h"
#include "rc_client.h"
#include "rc_consoles.h"
#include "rc_hash.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* RC_CLIENT_ACHIEVEMENT_WARNING_ID, private to rc_client.c */
#define FIRST_NOTICE_ID 101000001u

struct unl_client {
    rc_client_t *rc;
    unl_callbacks cb;
    void *ud;
};

typedef struct reply_t {
    rc_client_server_callback_t callback;
    void *data;
} reply_t;

struct unl_request {
    rc_api_request_t rc;
};

static int classify(int result, int status)
{
    switch (result) {
    case RC_OK:
        return UNL_OK;
    case RC_NO_RESPONSE:
        return UNL_NETWORK;
    case RC_LOGIN_REQUIRED:
    case RC_ACCESS_DENIED:
    case RC_INVALID_CREDENTIALS:
    case RC_EXPIRED_TOKEN:
        return UNL_AUTH;
    case RC_NO_GAME_LOADED:
    case RC_NOT_FOUND:
        return UNL_NOT_FOUND;
    case RC_ABORTED:
        return UNL_ABORTED;
    default:
        return status == 401 ? UNL_AUTH : UNL_SERVER;
    }
}

/* ---- client ---- */

static uint32_t RC_CCONV read_memory(uint32_t address, uint8_t *buffer, uint32_t size, rc_client_t *rc)
{
    unl_client *c = (unl_client *)rc_client_get_userdata(rc);
    return c->cb.read_memory(c->ud, address, buffer, size);
}

static void RC_CCONV server_call(const rc_api_request_t *request, rc_client_server_callback_t callback,
                                 void *data, rc_client_t *rc)
{
    unl_client *c = (unl_client *)rc_client_get_userdata(rc);
    reply_t *reply = (reply_t *)malloc(sizeof(*reply));
    if (!reply) {
        rc_api_server_response_t response = {"Out of memory", 13, RC_API_SERVER_RESPONSE_CLIENT_ERROR};
        callback(&response, data);
        return;
    }
    reply->callback = callback;
    reply->data = data;
    c->cb.request(c->ud, request->url, request->post_data, request->content_type, reply);
}

static void event(const rc_client_event_t *e, rc_client_t *rc)
{
    unl_client *c = (unl_client *)rc_client_get_userdata(rc);
    switch (e->type) {
    case RC_CLIENT_EVENT_ACHIEVEMENT_TRIGGERED: {
        unl_achievement a;
        a.id = e->achievement->id;
        a.points = e->achievement->points;
        a.type = e->achievement->type;
        a.rarity = e->achievement->rarity;
        a.unlock_time = (int64_t)e->achievement->unlock_time;
        a.title = e->achievement->title;
        a.description = e->achievement->description;
        a.badge_url = e->achievement->badge_url;
        a.badge_locked_url = e->achievement->badge_locked_url;
        c->cb.event(c->ud, UNL_EVENT_UNLOCKED, &a, NULL);
        break;
    }
    case RC_CLIENT_EVENT_GAME_COMPLETED:
        c->cb.event(c->ud, UNL_EVENT_COMPLETED, NULL, NULL);
        break;
    case RC_CLIENT_EVENT_SERVER_ERROR:
        c->cb.event(c->ud, UNL_EVENT_SERVER_ERROR, NULL, e->server_error->error_message);
        break;
    case RC_CLIENT_EVENT_DISCONNECTED:
        c->cb.event(c->ud, UNL_EVENT_DISCONNECTED, NULL, NULL);
        break;
    case RC_CLIENT_EVENT_RECONNECTED:
        c->cb.event(c->ud, UNL_EVENT_RECONNECTED, NULL, NULL);
        break;
    default:
        break;
    }
}

static void RC_CCONV login_done(int result, const char *message, rc_client_t *rc, void *ud)
{
    unl_client *c = (unl_client *)ud;
    (void)rc;
    c->cb.done(c->ud, UNL_DONE_LOGIN, classify(result, 0), message);
}

static void RC_CCONV load_done(int result, const char *message, rc_client_t *rc, void *ud)
{
    unl_client *c = (unl_client *)ud;
    (void)rc;
    c->cb.done(c->ud, UNL_DONE_LOAD, classify(result, 0), message);
}

unl_client *unl_client_new(const char *host, const unl_callbacks *callbacks, void *ud)
{
    unl_client *c = (unl_client *)calloc(1, sizeof(*c));
    if (!c)
        return NULL;
    c->cb = *callbacks;
    c->ud = ud;
    c->rc = rc_client_create(read_memory, server_call);
    if (!c->rc) {
        free(c);
        return NULL;
    }
    rc_client_set_userdata(c->rc, c);
    rc_client_set_event_handler(c->rc, event);
    rc_client_set_hardcore_enabled(c->rc, 0);
    if (host)
        rc_client_set_host(c->rc, host);
    return c;
}

void unl_client_free(unl_client *c)
{
    if (!c)
        return;
    /* rcheevos 12.5.0 dereferences a NULL game if it is unloaded between the answer that
     * completes the set and the next frame. A reset raises that pending event safely. */
    rc_client_reset(c->rc);
    rc_client_destroy(c->rc);
    free(c);
}

void unl_client_login(unl_client *c, const char *username, const char *token)
{
    rc_client_begin_login_with_token(c->rc, username, token, login_done, c);
}

void unl_client_load(unl_client *c, const char *hash)
{
    rc_client_begin_load_game(c->rc, hash, load_done, c);
}

void unl_client_reply(void *opaque, int status, const char *body, size_t length)
{
    reply_t *reply = (reply_t *)opaque;
    rc_api_server_response_t response;
    response.body = body;
    response.body_length = length;
    response.http_status_code = status;
    reply->callback(&response, reply->data);
    free(reply);
}

void unl_client_frame(unl_client *c) { rc_client_do_frame(c->rc); }
void unl_client_idle(unl_client *c) { rc_client_idle(c->rc); }
void unl_client_reset(unl_client *c) { rc_client_reset(c->rc); }
int unl_client_hardcore(const unl_client *c) { return rc_client_get_hardcore_enabled(c->rc); }

int unl_client_game(const unl_client *c, unl_game *game)
{
    const rc_client_game_t *g = rc_client_get_game_info(c->rc);
    if (!g || !g->id)
        return 0;
    game->id = g->id;
    game->title = g->title;
    game->icon_url = g->badge_url;
    return 1;
}

void unl_client_summary(const unl_client *c, uint32_t *total, uint32_t *unlocked, uint32_t *unsupported)
{
    rc_client_user_game_summary_t s;
    memset(&s, 0, sizeof(s));
    rc_client_get_user_game_summary(c->rc, &s);
    *total = s.num_core_achievements;
    *unlocked = s.num_unlocked_achievements;
    *unsupported = s.num_unsupported_achievements;
}

size_t unl_user_agent(char *buffer, size_t size) { return rc_client_get_user_agent_clause(NULL, buffer, size); }
uint32_t unl_first_notice_id(void) { return FIRST_NOTICE_ID; }

/* ---- stateless requests ---- */

static rc_api_host_t make_host(const char *host)
{
    rc_api_host_t h;
    memset(&h, 0, sizeof(h));
    h.host = host;
    return h;
}

static unl_request *finish(unl_request *r, int result)
{
    if (r && result != RC_OK) {
        unl_request_free(r);
        return NULL;
    }
    return r;
}

unl_request *unl_request_login(const char *host, const char *username, const char *password, const char *token)
{
    unl_request *r = (unl_request *)calloc(1, sizeof(*r));
    rc_api_host_t h = make_host(host);
    rc_api_login_request_t p;
    memset(&p, 0, sizeof(p));
    p.username = username;
    p.password = password;
    p.api_token = token;
    return r ? finish(r, rc_api_init_login_request_hosted(&r->rc, &p, &h)) : NULL;
}

unl_request *unl_request_resolve_hash(const char *host, const char *hash)
{
    unl_request *r = (unl_request *)calloc(1, sizeof(*r));
    rc_api_host_t h = make_host(host);
    rc_api_resolve_hash_request_t p;
    memset(&p, 0, sizeof(p));
    p.game_hash = hash;
    return r ? finish(r, rc_api_init_resolve_hash_request_hosted(&r->rc, &p, &h)) : NULL;
}

unl_request *unl_request_game_sets(const char *host, const char *username, const char *token, uint32_t game_id)
{
    unl_request *r = (unl_request *)calloc(1, sizeof(*r));
    rc_api_host_t h = make_host(host);
    rc_api_fetch_game_sets_request_t p;
    memset(&p, 0, sizeof(p));
    p.username = username;
    p.api_token = token;
    p.game_id = game_id;
    return r ? finish(r, rc_api_init_fetch_game_sets_request_hosted(&r->rc, &p, &h)) : NULL;
}

unl_request *unl_request_unlocks(const char *host, const char *username, const char *token, uint32_t game_id)
{
    unl_request *r = (unl_request *)calloc(1, sizeof(*r));
    rc_api_host_t h = make_host(host);
    rc_api_fetch_user_unlocks_request_t p;
    memset(&p, 0, sizeof(p));
    p.username = username;
    p.api_token = token;
    p.game_id = game_id;
    p.hardcore = 0;
    return r ? finish(r, rc_api_init_fetch_user_unlocks_request_hosted(&r->rc, &p, &h)) : NULL;
}

const char *unl_request_url(const unl_request *r) { return r->rc.url; }
const char *unl_request_body(const unl_request *r) { return r->rc.post_data; }
const char *unl_request_content_type(const unl_request *r) { return r->rc.content_type; }

void unl_request_free(unl_request *r)
{
    if (!r)
        return;
    rc_api_destroy_request(&r->rc);
    free(r);
}

static rc_api_server_response_t make_response(int status, const char *body, size_t length)
{
    rc_api_server_response_t r;
    r.body = body;
    r.body_length = length;
    r.http_status_code = status;
    return r;
}

static int outcome(int result, int status, const rc_api_response_t *response, char *error, size_t error_size)
{
    if (result == RC_OK && response->succeeded)
        return UNL_OK;
    if (result == RC_OK)
        result = RC_API_FAILURE;
    snprintf(error, error_size, "%s", response->error_message ? response->error_message : rc_error_str(result));
    return classify(result, status);
}

int unl_parse_login(int status, const char *body, size_t length, void *ud,
                    void (*on_user)(void *ud, const unl_user *user), char *error, size_t error_size)
{
    rc_api_server_response_t response = make_response(status, body, length);
    rc_api_login_response_t login;
    int result = rc_api_process_login_server_response(&login, &response);
    result = outcome(result, status, &login.response, error, error_size);
    if (result == UNL_OK) {
        unl_user user;
        user.username = login.username;
        user.display_name = login.display_name;
        user.token = login.api_token;
        user.avatar_url = login.avatar_url;
        user.score = login.score;
        user.score_softcore = login.score_softcore;
        on_user(ud, &user);
    }
    rc_api_destroy_login_response(&login);
    return result;
}

int unl_parse_resolve_hash(int status, const char *body, size_t length, uint32_t *game_id, char *error,
                           size_t error_size)
{
    rc_api_server_response_t response = make_response(status, body, length);
    rc_api_resolve_hash_response_t resolved;
    int result = rc_api_process_resolve_hash_server_response(&resolved, &response);
    result = outcome(result, status, &resolved.response, error, error_size);
    *game_id = result == UNL_OK ? resolved.game_id : 0;
    rc_api_destroy_resolve_hash_response(&resolved);
    return result;
}

int unl_parse_game_sets(int status, const char *body, size_t length, void *ud,
                        void (*on_game)(void *ud, const unl_game *game),
                        void (*on_achievement)(void *ud, const unl_achievement *achievement), char *error,
                        size_t error_size)
{
    rc_api_server_response_t response = make_response(status, body, length);
    rc_api_fetch_game_sets_response_t sets;
    int result = rc_api_process_fetch_game_sets_server_response(&sets, &response);
    result = outcome(result, status, &sets.response, error, error_size);
    if (result == UNL_OK && sets.id == 0) {
        snprintf(error, error_size, "Unknown game");
        result = UNL_NOT_FOUND;
    }
    if (result == UNL_OK) {
        uint32_t s, i;
        unl_game game;
        game.id = sets.id;
        game.title = sets.title;
        game.icon_url = sets.image_url;
        on_game(ud, &game);
        for (s = 0; s < sets.num_sets; ++s) {
            for (i = 0; i < sets.sets[s].num_achievements; ++i) {
                const rc_api_achievement_definition_t *d = &sets.sets[s].achievements[i];
                unl_achievement a;
                if (d->category != RC_ACHIEVEMENT_CATEGORY_CORE || d->id >= FIRST_NOTICE_ID)
                    continue;
                a.id = d->id;
                a.points = d->points;
                a.type = d->type;
                a.rarity = d->rarity;
                a.unlock_time = 0;
                a.title = d->title;
                a.description = d->description;
                a.badge_url = d->badge_url;
                a.badge_locked_url = d->badge_locked_url;
                on_achievement(ud, &a);
            }
        }
    }
    rc_api_destroy_fetch_game_sets_response(&sets);
    return result;
}

int unl_parse_unlocks(int status, const char *body, size_t length, void *ud,
                      void (*on_id)(void *ud, uint32_t achievement_id), char *error, size_t error_size)
{
    rc_api_server_response_t response = make_response(status, body, length);
    rc_api_fetch_user_unlocks_response_t unlocks;
    int result = rc_api_process_fetch_user_unlocks_server_response(&unlocks, &response);
    result = outcome(result, status, &unlocks.response, error, error_size);
    if (result == UNL_OK) {
        uint32_t i;
        for (i = 0; i < unlocks.num_achievement_ids; ++i)
            on_id(ud, unlocks.achievement_ids[i]);
    }
    rc_api_destroy_fetch_user_unlocks_response(&unlocks);
    return result;
}

/* ---- hashing ---- */

typedef struct hash_error {
    char *text;
    size_t size;
} hash_error;

static void RC_CCONV on_hash_error(const char *message, const rc_hash_iterator_t *iterator)
{
    const hash_error *e = (const hash_error *)iterator->userdata;
    snprintf(e->text, e->size, "%s", message);
}

int unl_hash_file(uint32_t console_id, const char *path, char hash[33], char *error, size_t error_size)
{
    rc_hash_iterator_t it;
    hash_error e;
    int ok;
    e.text = error;
    e.size = error_size;
    rc_hash_initialize_iterator(&it, path, NULL, 0);
    it.userdata = &e;
    it.callbacks.error_message = on_hash_error;
    ok = rc_hash_generate(hash, console_id, &it);
    rc_hash_destroy_iterator(&it);
    return ok;
}

/* The only error raised before the first candidate is tried is an extension rcheevos does
 * not know, after which it guesses a console just to hash the file. */
static void RC_CCONV on_guess_error(const char *message, const rc_hash_iterator_t *iterator)
{
    (void)message;
    if (iterator->index < 0)
        *(int *)iterator->userdata = 1;
}

uint32_t unl_guess_console(const char *path)
{
    rc_hash_iterator_t it;
    uint32_t console = 0;
    int unknown = 0, hashed;
    char hash[33];
    rc_hash_initialize_iterator(&it, path, NULL, 0);
    it.userdata = &unknown;
    it.callbacks.error_message = on_guess_error;
    /* The candidates are filled in by the first iteration. */
    hashed = rc_hash_iterate(hash, &it);
    if (unknown) {
        rc_hash_destroy_iterator(&it);
        return 0;
    }
    if (it.consoles[0] && !it.consoles[1])
        console = it.consoles[0];
    else if (it.consoles[0]) {
        /* Disc hashing checks the disc's own header, so the first console that yields a
         * hash is the right one. Cartridge dumps have no such check: leave them unknown. */
        size_t i;
        int discs = 1;
        for (i = 0; i < sizeof(it.consoles) && it.consoles[i]; ++i) {
            switch (it.consoles[i]) {
            case RC_CONSOLE_3DO:
            case RC_CONSOLE_ATARI_JAGUAR_CD:
            case RC_CONSOLE_DREAMCAST:
            case RC_CONSOLE_GAMECUBE:
            case RC_CONSOLE_NEO_GEO_CD:
            case RC_CONSOLE_PC_ENGINE_CD:
            case RC_CONSOLE_PCFX:
            case RC_CONSOLE_PLAYSTATION:
            case RC_CONSOLE_PLAYSTATION_2:
            case RC_CONSOLE_PLAYSTATION_3:
            case RC_CONSOLE_PSP:
            case RC_CONSOLE_SATURN:
            case RC_CONSOLE_SEGA_CD:
            case RC_CONSOLE_WII:
                break;
            default:
                discs = 0;
            }
        }
        if (discs && hashed)
            console = it.consoles[it.index - 1];
    }
    rc_hash_destroy_iterator(&it);
    /* rcheevos tries Saturn as Sega CD, and takes any archive for an arcade set. */
    return console == RC_CONSOLE_SEGA_CD || console == RC_CONSOLE_ARCADE ? 0 : console;
}
