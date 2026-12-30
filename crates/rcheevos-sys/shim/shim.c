#include "shim.h"

#include "rc_api_runtime.h"
#include "rc_api_user.h"
#include "rc_client.h"
#include "rc_consoles.h"
#include "rc_hash.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

/* RC_CLIENT_ACHIEVEMENT_WARNING_ID, private to rc_client.c */
#define FIRST_NOTICE_ID 101000001u

struct unl_client {
    rc_client_t *rc;
    unl_callbacks cb;
    void *ud;
    uint32_t console_id;
    char wrong_console[160]; /* why the set was turned down, or empty */
    int award_refused;
};

enum kind { KIND_OTHER, KIND_SETS, KIND_AWARD };

typedef struct reply_t {
    unl_client *client;
    enum kind kind;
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

/* What went wrong, for people. Never the server's own words, which may be a piece of any page
 * that answered in its place. Without an answer, `message` is what our side put there. */
static const char *explain(int result, int status, const char *message)
{
    switch (result) {
    case RC_NO_RESPONSE:
        return message ? message : "The server did not answer";
    case RC_INVALID_CREDENTIALS:
        return "Wrong username or password";
    case RC_EXPIRED_TOKEN:
    case RC_LOGIN_REQUIRED:
        return "The login has expired";
    case RC_ACCESS_DENIED:
        return "RetroAchievements denied access to this account";
    case RC_NO_GAME_LOADED:
    case RC_NOT_FOUND:
        return "RetroAchievements does not know it";
    default:
        return status == 401 ? "The server rejected the login" : "The server sent an unexpected answer";
    }
}

/* Clears everything rcheevos wrote to a buffer, before it is freed. */
static void wipe(rc_buffer_t *buffer)
{
    rc_buffer_chunk_t *chunk;
    for (chunk = &buffer->chunk; chunk; chunk = chunk->next) {
        if (chunk->start)
            explicit_bzero(chunk->start, (size_t)(chunk->end - chunk->start));
    }
}

/* ---- client ---- */

static uint32_t RC_CCONV read_memory(uint32_t address, uint8_t *buffer, uint32_t size, rc_client_t *rc)
{
    unl_client *c = (unl_client *)rc_client_get_userdata(rc);
    return c->cb.read_memory(c->ud, address, buffer, size);
}

static int is_call(const rc_api_request_t *request, const char *call)
{
    return request->post_data && strncmp(request->post_data, call, strlen(call)) == 0;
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
    reply->client = c;
    reply->kind = is_call(request, "r=achievementsets&")    ? KIND_SETS
                  : is_call(request, "r=awardachievement&") ? KIND_AWARD
                                                            : KIND_OTHER;
    reply->callback = callback;
    reply->data = data;
    c->cb.request(c->ud, request->url, request->post_data, request->content_type, reply);
}

static void achievement_event(unl_client *c, int event, const rc_client_achievement_t *from)
{
    unl_achievement a;
    a.id = from->id;
    a.points = from->points;
    a.type = from->type;
    a.rarity = from->rarity;
    a.unlock_time = (int64_t)from->unlock_time;
    a.title = from->title;
    a.description = from->description;
    a.badge_url = from->badge_url;
    a.badge_locked_url = from->badge_locked_url;
    c->cb.event(c->ud, event, &a, NULL);
}

static void event(const rc_client_event_t *e, rc_client_t *rc)
{
    unl_client *c = (unl_client *)rc_client_get_userdata(rc);
    switch (e->type) {
    case RC_CLIENT_EVENT_ACHIEVEMENT_TRIGGERED:
        achievement_event(c, UNL_EVENT_UNLOCKED, e->achievement);
        break;
    case RC_CLIENT_EVENT_ACHIEVEMENT_CHALLENGE_INDICATOR_SHOW:
        achievement_event(c, UNL_EVENT_CHALLENGE_SHOWN, e->achievement);
        break;
    case RC_CLIENT_EVENT_ACHIEVEMENT_CHALLENGE_INDICATOR_HIDE:
        achievement_event(c, UNL_EVENT_CHALLENGE_HIDDEN, e->achievement);
        break;
    case RC_CLIENT_EVENT_GAME_COMPLETED:
        c->cb.event(c->ud, UNL_EVENT_COMPLETED, NULL, NULL);
        break;
    case RC_CLIENT_EVENT_SERVER_ERROR:
        if (strcmp(e->server_error->api, "award_achievement") != 0)
            break;
        c->award_refused = 1;
        c->cb.event(c->ud, UNL_EVENT_REFUSED, NULL, explain(e->server_error->result, 0, NULL));
        break;
    default:
        break;
    }
}

static void RC_CCONV login_done(int result, const char *message, rc_client_t *rc, void *ud)
{
    unl_client *c = (unl_client *)ud;
    (void)rc;
    c->cb.done(c->ud, UNL_DONE_LOGIN, classify(result, 0), explain(result, 0, message));
}

static void RC_CCONV load_done(int result, const char *message, rc_client_t *rc, void *ud)
{
    unl_client *c = (unl_client *)ud;
    (void)rc;
    if (c->wrong_console[0])
        c->cb.done(c->ud, UNL_DONE_LOAD, UNL_WRONG_CONSOLE, c->wrong_console);
    else
        c->cb.done(c->ud, UNL_DONE_LOAD, classify(result, 0), explain(result, 0, message));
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

void unl_client_load(unl_client *c, const char *hash, uint32_t console_id)
{
    c->console_id = console_id;
    c->wrong_console[0] = '\0';
    rc_client_begin_load_game(c->rc, hash, load_done, c);
}

/* Consoles whose sets read the same addresses count as one. */
static uint32_t memory_layout(uint32_t console_id)
{
    switch (console_id) {
    /* One map in rcheevos. The older console only lacks the extra banks, and games for both
     * are filed under either. */
    case RC_CONSOLE_GAMEBOY_COLOR:
        return RC_CONSOLE_GAMEBOY;
    /* The disk system is an add-on that keeps the console's RAM in place, and rcheevos itself
     * takes .fds files for NES ones. */
    case RC_CONSOLE_FAMICOM_DISK_SYSTEM:
        return RC_CONSOLE_NINTENDO;
    /* rcheevos keeps these two aligned on purpose, and an .nds file can be for either. */
    case RC_CONSOLE_NINTENDO_DSI:
        return RC_CONSOLE_NINTENDO_DS;
    default:
        return console_id;
    }
}

/* rcheevos 12.5.0 copies these strings without checking that the server sent them. */
static int complete(const rc_api_fetch_game_sets_response_t *sets)
{
    uint32_t s, i;
    if (!sets->title || !sets->image_url)
        return 0;
    for (s = 0; s < sets->num_sets; ++s) {
        const rc_api_achievement_set_definition_t *set = &sets->sets[s];
        if (!set->image_url || !set->image_name)
            return 0;
        for (i = 0; i < set->num_achievements; ++i) {
            const rc_api_achievement_definition_t *a = &set->achievements[i];
            if (!a->title || !a->description || !a->definition || !a->badge_name)
                return 0;
        }
        for (i = 0; i < set->num_leaderboards; ++i) {
            const rc_api_leaderboard_definition_t *l = &set->leaderboards[i];
            if (!l->title || !l->description || !l->definition)
                return 0;
        }
    }
    return 1;
}

/* Returns the answer rcheevos gets instead of a set it should not load, or NULL.
 *
 * This happens before rcheevos sees the set because it opens the play session first and looks
 * at the set afterwards. A game without any sets would then also make it use its load state
 * after freeing it, if the session request failed. */
static const char *turn_down(unl_client *c, const rc_api_server_response_t *response)
{
    static const char not_found[] = "{\"Success\":false,\"Error\":\"-\",\"Code\":\"not_found\"}";
    static const char broken[] = "{\"Success\":false,\"Error\":\"-\"}";
    rc_api_fetch_game_sets_response_t sets;
    const char *instead = NULL;
    if (rc_api_process_fetch_game_sets_server_response(&sets, response) == RC_OK && sets.response.succeeded &&
        sets.id) {
        if (memory_layout(sets.console_id) != memory_layout(c->console_id)) {
            snprintf(c->wrong_console, sizeof(c->wrong_console),
                     "This game's achievements are for %s, but the port says it is a %s game",
                     rc_console_name(sets.console_id), rc_console_name(c->console_id));
            instead = not_found;
        } else if (!sets.num_sets) {
            instead = not_found;
        } else if (!complete(&sets)) {
            instead = broken;
        }
    }
    wipe(&sets.response.buffer);
    rc_api_destroy_fetch_game_sets_response(&sets);
    return instead;
}

static int awarded(const rc_api_server_response_t *response)
{
    rc_api_award_achievement_response_t award;
    int ok = rc_api_process_award_achievement_server_response(&award, response) == RC_OK && award.response.succeeded;
    rc_api_destroy_award_achievement_response(&award);
    return ok;
}

int unl_client_reply(void *opaque, int status, const char *body, size_t length)
{
    reply_t *reply = (reply_t *)opaque;
    unl_client *c = reply->client;
    rc_api_server_response_t response;
    int settled = 0;
    response.body = body;
    response.body_length = length;
    response.http_status_code = status;
    if (reply->kind == KIND_SETS) {
        const char *instead = turn_down(c, &response);
        if (instead) {
            response.body = instead;
            response.body_length = strlen(instead);
            response.http_status_code = 200;
        }
    } else if (reply->kind == KIND_AWARD) {
        settled = awarded(&response);
    }
    c->award_refused = 0;
    reply->callback(&response, reply->data);
    settled |= c->award_refused;
    free(reply);
    return settled;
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
    wipe(&r->rc.buffer);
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
    snprintf(error, error_size, "%s", explain(result, status, response->error_message));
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
    wipe(&login.response.buffer);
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
    wipe(&sets.response.buffer);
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

/* rcheevos 12.5.0 never returns from two inputs: a playlist that leads to itself, and an .iso
 * taken for a PC Engine CD, also when it comes from a playlist. Both open the file again at
 * every level, so this is where they can be stopped. */
static _Thread_local struct {
    rc_hash_filereader_open_file_handler open;
    uint32_t console_id;
    int playlists;
    const char *refused;
} guard;

static int has_extension(const char *path, const char *extension)
{
    const size_t n = strlen(path), e = strlen(extension);
    return n >= e && strcasecmp(path + n - e, extension) == 0;
}

static void *RC_CCONV guarded_open(const char *path)
{
    if (has_extension(path, ".m3u") && guard.playlists++) {
        guard.refused = "The playlist leads to another playlist";
        return NULL;
    }
    if (guard.console_id == RC_CONSOLE_PC_ENGINE_CD && has_extension(path, ".iso")) {
        guard.refused = "Use the .cue file of the disc";
        return NULL;
    }
    return guard.open(path);
}

/* `console_id` is 0 when unknown. */
static void start_guard(rc_hash_iterator_t *it, uint32_t console_id)
{
    guard.open = it->callbacks.filereader.open;
    guard.console_id = console_id;
    guard.playlists = 0;
    guard.refused = NULL;
    it->callbacks.filereader.open = guarded_open;
}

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
    start_guard(&it, console_id);
    it.userdata = &e;
    it.callbacks.error_message = on_hash_error;
    ok = rc_hash_generate(hash, console_id, &it);
    rc_hash_destroy_iterator(&it);
    if (!ok && guard.refused)
        snprintf(error, error_size, "%s", guard.refused);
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
    start_guard(&it, 0);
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
