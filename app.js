const { createApp, nextTick } = Vue;

const SUPABASE_URL = "";
const SUPABASE_ANON_KEY = "";
const SUPABASE_CONFIGURADO = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
const SUPABASE_INCOMPLETO = Boolean(SUPABASE_URL || SUPABASE_ANON_KEY) && !SUPABASE_CONFIGURADO;
const supabaseClient = SUPABASE_CONFIGURADO && window.supabase
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;

createApp({
    data() {
        return {
            alumnos: [],
            nuevo: { nombre: "" },
            buscar: "",
            mensaje: "",
            alumnoqr: null,
            scanner: null,
            procesando: false,
            usuario: null,
            nubeActiva: SUPABASE_CONFIGURADO || SUPABASE_INCOMPLETO,
            cargando: false,
            errorConexion: false,
            conexionLista: false,
            estadoConexion: "Preparando conexión…",
            etiquetaConexion: "Conectando",
            authSubscription: null
        };
    },
    computed: {
        alumnosfiltrados() {
            const termino = this.buscar.trim().toLowerCase();
            return this.alumnos.filter(alumno =>
                String(alumno.nombre || "").toLowerCase().includes(termino)
            );
        },
        bloqueado() {
            return this.nubeActiva && (!this.usuario || this.cargando || !supabaseClient);
        }
    },
    methods: {
        mostrarError(contexto, error) {
            const detalle = error && error.message ? ": " + error.message : "";
            this.mensaje = contexto + detalle;
            this.errorConexion = true;
            this.conexionLista = false;
            this.estadoConexion = contexto + detalle;
            this.etiquetaConexion = "Revisa la conexión";
        },
        guardar() {
            if (this.nubeActiva) return;

            try {
                localStorage.setItem("alumnos", JSON.stringify(this.alumnos));
            } catch (error) {
                this.mostrarError("No se pudieron guardar los datos en este dispositivo", error);
            }
        },
        async cargarAlumnosRemotos() {
            if (!this.usuario || !supabaseClient) return;

            this.cargando = true;
            this.estadoConexion = "Cargando alumnos desde la base de datos…";
            this.etiquetaConexion = "Sincronizando";
            try {
                const { data, error } = await supabaseClient
                    .from("alumnos")
                    .select("id, nombre, atendido")
                    .order("created_at", { ascending: true });

                if (error) throw error;

                this.alumnos = data || [];
                this.errorConexion = false;
                this.conexionLista = true;
                this.estadoConexion = "Datos sincronizados con Supabase.";
                this.etiquetaConexion = "Conectado con GitHub";
            } catch (error) {
                this.mostrarError("No se pudieron cargar los alumnos de Supabase", error);
            } finally {
                this.cargando = false;
            }
        },
        async conectarGitHub() {
            if (!supabaseClient) {
                this.mostrarError("Falta configurar Supabase o no se pudo cargar su biblioteca");
                return;
            }

            this.cargando = true;
            try {
                const { error } = await supabaseClient.auth.signInWithOAuth({
                    provider: "github",
                    options: { redirectTo: window.location.href.split("#")[0] }
                });
                if (error) throw error;
            } catch (error) {
                this.mostrarError("No se pudo iniciar sesión con GitHub", error);
                this.cargando = false;
            }
        },
        async desconectarGitHub() {
            if (!supabaseClient) return;

            try {
                const { error } = await supabaseClient.auth.signOut();
                if (error) throw error;
            } catch (error) {
                this.mostrarError("No se pudo cerrar la sesión de GitHub", error);
            }
        },
        async agregarAlumno() {
            const nombre = this.nuevo.nombre.trim();
            if (!nombre) {
                this.mensaje = "Escribe el nombre del alumno.";
                return;
            }

            if (this.nubeActiva) {
                if (!this.usuario || !supabaseClient) return;

                try {
                    const { data, error } = await supabaseClient
                        .from("alumnos")
                        .insert({ nombre, user_id: this.usuario.id })
                        .select("id, nombre, atendido")
                        .single();
                    if (error) throw error;

                    this.alumnos.push(data);
                    this.nuevo.nombre = "";
                    this.mensaje = "Alumno guardado en la base de datos.";
                } catch (error) {
                    this.mostrarError("No se pudo guardar el alumno", error);
                }
                return;
            }

            const id = window.crypto && window.crypto.randomUUID
                ? window.crypto.randomUUID()
                : String(Date.now());
            this.alumnos.push({ id, nombre, atendido: false });
            this.nuevo.nombre = "";
            this.guardar();
            this.mensaje = "Alumno guardado en este dispositivo.";
        },
        async marcarAtendido(alumno) {
            if (alumno.atendido) {
                this.mensaje = "Este alumno ya fue atendido.";
                return;
            }

            if (this.nubeActiva) {
                if (!this.usuario || !supabaseClient) return;

                try {
                    const { data, error } = await supabaseClient
                        .from("alumnos")
                        .update({ atendido: true })
                        .eq("id", alumno.id)
                        .eq("user_id", this.usuario.id)
                        .select("id, nombre, atendido")
                        .single();
                    if (error) throw error;

                    Object.assign(alumno, data);
                } catch (error) {
                    this.mostrarError("No se pudo actualizar el estado del alumno", error);
                    return;
                }
            } else {
                alumno.atendido = true;
                this.guardar();
            }

            this.mensaje = alumno.nombre + " ha sido atendido.";
        },
        async buscarporqr(codigo) {
            const alumno = this.alumnos.find(alumno =>
                String(alumno.id) === String(codigo).trim()
            );

            if (!alumno) {
                this.mensaje = "Alumno no encontrado.";
                return;
            }

            if (alumno.atendido) {
                this.mensaje = alumno.nombre + " ya fue atendido.";
                return;
            }

            await this.marcarAtendido(alumno);
        },
        async iniciarscanner() {
            if (this.scanner) return;

            if (typeof Html5Qrcode === "undefined") {
                this.mensaje = "No se pudo cargar el lector de códigos QR.";
                return;
            }

            try {
                this.scanner = new Html5Qrcode("reader");
                await this.scanner.start(
                    { facingMode: "environment" },
                    { fps: 10, qrbox: { width: 250, height: 250 } },
                    codigo => {
                        if (this.procesando) return;

                        this.procesando = true;
                        this.buscarporqr(codigo);
                        setTimeout(() => { this.procesando = false; }, 2000);
                    }
                );
            } catch (error) {
                this.scanner = null;
                this.mensaje = "No se pudo activar la cámara: " +
                    (error && error.message ? error.message : "comprueba los permisos del navegador.");
            }
        },
        async detenerscanner() {
            if (!this.scanner) return;

            try {
                await this.scanner.stop();
                await this.scanner.clear();
                this.scanner = null;
            } catch (error) {
                this.mensaje = "No se pudo detener el lector QR: " +
                    (error && error.message ? error.message : "error desconocido.");
            }
        },
        async generarqr(alumno) {
            if (typeof QRCode === "undefined") {
                this.mensaje = "No se pudo cargar el generador de códigos QR.";
                return;
            }

            this.alumnoqr = alumno;
            await nextTick();

            const contenedor = document.getElementById("codigoQR");
            if (!contenedor) return;

            contenedor.innerHTML = "";
            new QRCode(contenedor, { text: String(alumno.id), width: 200, height: 200 });
        }
    },
    async mounted() {
        if (SUPABASE_INCOMPLETO) {
            this.mostrarError("La configuración de Supabase está incompleta. Completa ambas claves.");
            return;
        }

        if (!this.nubeActiva) {
            try {
                const almacenados = JSON.parse(localStorage.getItem("alumnos") || "[]");
                if (!Array.isArray(almacenados)) {
                    throw new Error("el formato guardado no es una lista.");
                }

                this.alumnos = almacenados;
                this.estadoConexion = "Modo local: los datos solo están en este dispositivo.";
                this.etiquetaConexion = "Solo este dispositivo";
                return;
            } catch (error) {
                this.mostrarError("No se pudieron leer los datos guardados localmente", error);
                return;
            }
        }

        if (!supabaseClient) {
            this.mostrarError("No se pudo cargar Supabase. Revisa la biblioteca y la configuración.");
            return;
        }

        this.cargando = true;
        try {
            const { data, error } = await supabaseClient.auth.getSession();
            if (error) throw error;

            this.usuario = data.session ? data.session.user : null;
            this.authSubscription = supabaseClient.auth.onAuthStateChange((_event, session) => {
                this.usuario = session ? session.user : null;
                if (this.usuario) {
                    setTimeout(() => this.cargarAlumnosRemotos(), 0);
                } else {
                    this.alumnos = [];
                    this.conexionLista = false;
                    this.estadoConexion = "Conecta tu cuenta de GitHub para consultar tus alumnos.";
                    this.etiquetaConexion = "Sesión requerida";
                }
            }).data.subscription;

            if (this.usuario) {
                await this.cargarAlumnosRemotos();
            } else {
                this.estadoConexion = "Conecta tu cuenta de GitHub para consultar tus alumnos.";
                this.etiquetaConexion = "Sesión requerida";
            }
        } catch (error) {
            this.mostrarError("No se pudo iniciar la conexión con Supabase", error);
        } finally {
            this.cargando = false;
        }
    },
    beforeUnmount() {
        if (this.authSubscription) {
            this.authSubscription.unsubscribe();
        }
        this.detenerscanner();
    }
}).mount("#app");
