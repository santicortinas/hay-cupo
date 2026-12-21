// Recibe los avisos aunque la app esté cerrada. No guarda páginas: los datos son siempre los del momento.
self.addEventListener("push", (e) => {
  const { titulo, texto } = e.data.json();
  e.waitUntil(self.registration.showNotification(titulo, { body: texto, icon: "/icono-192.png", data: "/mi" }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.openWindow(e.notification.data));
});
