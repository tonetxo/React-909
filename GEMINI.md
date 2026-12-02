Rol: Eres un ingeniero experto en Web Audio API, TypeScript y sistemas de tiempo real. Tarea: Revisar la base de código de "O Grove Son" (React-909), una Groovebox híbrida (Web/Electron). Objetivo Principal: Analizar la estabilidad, el rendimiento y la precisión, con un enfoque crítico en la implementación del reloj MIDI (MIDI Sync).

1. Descripción General del Proyecto

Es una aplicación de producción musical (Groovebox) construida con React 19, TypeScript, Vite y Electron. Emula el flujo de trabajo de una Roland TR-909 clásica pero añade síntesis de bajos (estilo 303) y un Vocoder en tiempo real.

La arquitectura se basa en un patrón de Singleton para el motor de audio (AudioEngine) que gestiona el contexto de Web Audio, mientras que React gestiona el estado de la UI. La secuenciación precisa se delega a AudioWorklets para evitar el bloqueo del hilo principal.

2. Arquitectura de Audio y Secuenciación

    services/audioService.ts: El núcleo de la aplicación (AudioEngine). Gestiona el AudioContext, la carga del AudioWorklet del vocoder, el enrutamiento de buses (drums, bass, efectos) y la programación de eventos (audio + reloj MIDI) usando un sistema de lookahead y cálculo de duración con swing (computeStepDuration).

    sequencer/SequencerEngine.ts: Puente entre el estado de React (patrones, canciones) y AudioEngine, con soporte para inyección de dependencias en tests.

    hooks/: Hooks personalizados de React (useProjectState.ts, useVocoder.ts, useToast.ts) para separar dominio, entrada de notas/micrófono y notificaciones de la coordinación de UI en App.tsx.

    services/synthesis.ts: Generación de sonido mediante osciladores y buffer de ruido compartido (sin samples externos) para la batería y el bajo (BasslineSynth).

    services/vocoder-processor.js: Implementación del vocoder de 24 bandas procesando entrada de micrófono en tiempo real mediante AudioWorklet (carrier externo o sintetizador polifónico interno).

3. ÁREA CRÍTICA: Sincronización MIDI (MIDI Clock)

Esta es la parte más sensible del código y requiere una revisión exhaustiva. El sistema funciona como Maestro de Reloj MIDI enviando mensajes de Start (0xFA), Stop (0xFC) y Clock (0xF8).

Flujo de la Sincronización:

    Generación de Pulsos: AudioEngine (services/audioService.ts) calcula el tiempo absoluto de cada paso y deriva 6 ticks MIDI por semicorchea (24 PPQ) usando anclas temporales (anchorAudioTime / anchorPerfTime) para evitar deriva respecto al reloj de audio.

    Compensación de Latencia: Se compensa con audioContext.outputLatency + window.MIDI_LATENCY_OFFSET antes de programar los mensajes en el hilo principal.

    Envío MIDI: services/MidiService.ts recibe estos timestamps y llama a midiOutput.send() con DOMHighResTimeStamp para evitar el jitter del hilo principal, gestionando además hot-plug de puertos y entrada de notas MIDI.

    Esclavo Electron (Testing): electron-slave.js (ESM) contiene una implementación de un esclavo MIDI usando easymidi (Node.js) para validar la estabilidad del reloj generado por la app.

Puntos específicos a revisar en MIDI:

    Condiciones de carrera en start/stop y limpieza de timers pendientes dentro de services/audioService.ts.

    La precisión y estabilidad de las anclas anchorAudioTime / anchorPerfTime y la transición entre patrones (queuePattern / setStopAtEndOfPattern).

    Hot-plug y sincronización de selección de puertos entre services/MidiService.ts y components/MidiPortSelector.tsx.

4. Estructura de Archivos Clave

    services/audioService.ts: CRÍTICO. Lógica de scheduling, reloj MIDI y gestión del ciclo de vida del audio.

    services/MidiService.ts: Interfaz con la Web MIDI API (salidas de reloj y entradas de notas).

    sequencer/SequencerEngine.ts: Máquina de estados de reproducción y Song Mode.

    services/synthesis.ts: Síntesis de batería y bajo (incluye lógica de Slide y Tie en BasslineSynth).

    services/vocoder-processor.js: AudioWorklet del vocoder.

    components/BasslineSequencer.tsx: Lógica de UI para la línea de bajo (incluye slide/tie).

    electron-slave.js: Script de lado servidor para validación de reloj.

5. Problemas Conocidos / Historial Reciente

    Se eliminó el antiguo clock-processor y se unificó el scheduling audio+MIDI en AudioEngine usando anclas temporales absolutas.

    Se añadieron guardas de concurrencia en start()/toggleVocoder(), validación estricta en projectIO.ts y tipado TypeScript strict.

    El bajo implementa lógica de "Slide" y "Tie" que interactúa directamente con los nodos de audio (BasslineSynth.playNote en synthesis.ts).

Instrucción para el Asistente: Por favor, analiza los archivos proporcionados basándote en este contexto. Identifica posibles condiciones de carrera, imprecisiones temporales en el código del reloj, o malas prácticas en la gestión de memoria de los nodos de audio. Si encuentras lógica en validate-sync-fixes.sh que no coincida con el código actual, señálalo.