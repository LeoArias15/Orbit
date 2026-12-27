/* Se carga con LD_PRELOAD en un Orbit ya instalado: añade recorrido.js a la
 * interfaz y cuenta las imágenes que dibuja mpv. No cambia Orbit. Ver medir.py.
 *
 * Las funciones se declaran aquí para compilar sin las cabeceras de WebKit. */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

static void *real(const char *name) { return dlsym(RTLD_NEXT, name); }
static void *any(const char *name) { return dlsym(RTLD_DEFAULT, name); }

static double now(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return t.tv_sec * 1e3 + t.tv_nsec / 1e6;
}

/* Video: tiempo entre una imagen y la siguiente, y lo que tarda en dibujarse. */
static void *player;
static int frames, late;
static double last, longest, drawing;

int mpv_render_context_create(void **context, void *handle, void *params) {
  player = handle;
  int (*create)(void **, void *, void *) = real("mpv_render_context_create");
  return create(context, handle, params);
}

int mpv_render_context_render(void *context, void *params) {
  static int (*render)(void *, void *);
  if (!render) render = real("mpv_render_context_render");
  double start = now(), gap = start - last;
  int result = render(context, params);
  drawing += now() - start;
  if (frames++ && gap > longest) longest = gap;
  if (frames > 1 && gap > 60) late++;
  last = start;
  return result;
}

static void print_video(void) {
  char *(*get)(void *, const char *) = any("mpv_get_property_string");
  void (*release)(void *) = any("mpv_free");
  const char *names[] = {"hwdec-current", "video-params/w", "container-fps", "frame-drop-count",
                         "decoder-frame-drop-count"};
  printf("VIDEO {\"imagenes\":%d,\"tarde\":%d,\"espera_ms\":%.0f,\"dibujo_ms\":%.2f", frames, late,
         longest, frames ? drawing / frames : 0);
  for (int i = 0; player && get && i < 5; i++) {
    char *value = get(player, names[i]);
    printf(",\"%s\":\"%s\"", names[i], value ? value : "");
    if (value) release(value);
  }
  printf("}\n");
  frames = late = 0;
  longest = drawing = 0;
}

/* Interfaz: recorrido.js avisa por aquí de cada tramo. */
static void on_message(void *manager, void *result, void *data) {
  (void)manager, (void)data;
  void *(*value_of)(void *) = any("webkit_javascript_result_get_js_value");
  char *(*text_of)(void *) = any("jsc_value_to_string");
  char *text = text_of(value_of(result));
  print_video();
  printf("TRAMO %s\n", text);
  fflush(stdout);
}

static char *read_script(void) {
  const char *path = getenv("ORBIT_RECORRIDO");
  FILE *file = path ? fopen(path, "r") : NULL;
  if (!file) return NULL;
  char *text = calloc(1, 1 << 20);
  size_t size = fread(text, 1, (1 << 20) - 1, file);
  text[size] = 0;
  fclose(file);
  return text;
}

void webkit_web_view_load_uri(void *view, const char *uri) {
  static int ready;
  char *script = ready++ ? NULL : read_script();
  if (script) {
    void *(*manager_of)(void *) = any("webkit_web_view_get_user_content_manager");
    void *(*new_script)(const char *, int, int, void *, void *) = any("webkit_user_script_new");
    void (*add)(void *, void *) = any("webkit_user_content_manager_add_script");
    int (*listen)(void *, const char *) =
        any("webkit_user_content_manager_register_script_message_handler");
    unsigned long (*connect)(void *, const char *, void *, void *, void *, int) =
        any("g_signal_connect_data");
    void *manager = manager_of(view);
    connect(manager, "script-message-received::medir", on_message, NULL, NULL, 0);
    listen(manager, "medir");
    /* Solo en la página principal, y al terminar de leerla. */
    add(manager, new_script(script, 1, 1, NULL, NULL));
  }
  void (*load)(void *, const char *) = real("webkit_web_view_load_uri");
  load(view, uri);
}
