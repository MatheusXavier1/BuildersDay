import { ConsolidatedRoutineItem, type CalendarParseResponse } from "@/types/mobility";

/**
 * Agenda de demonstração (dado de exemplo): compromisso fictício em pontos reais da linha 371.
 * Repete todos os dias porque o pedido {demo:true} não informa a data do relógio simulado.
 */
const DEMO = [
  { id: "cal-demo-tiradentes", title: "Reunião na Praça Tiradentes (exemplo)", targetTime: "11:30", linha: "371",
    stop: "1010O00103C0", origem: "Estação São Cristóvão :: Norte", destino: "Praça Tiradentes" },
];

export function agendaDemo(): CalendarParseResponse {
  return {
    items: DEMO.map((d) =>
      ConsolidatedRoutineItem.parse({
        id: d.id, source: "google_calendar", title: d.title, targetTime: d.targetTime,
        date: null, daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        originStopId: d.stop, originLabel: d.origem, destinationLabel: d.destino,
        preferredLines: [d.linha], bufferMinutes: 10,
      }),
    ),
    ignored: 0,
  };
}
