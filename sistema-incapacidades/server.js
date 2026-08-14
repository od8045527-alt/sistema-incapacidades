require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const session = require('express-session');
const twilio = require('twilio');
const Incapacidad = require('./models/Incapacidad');

const app = express();

// Configuración de Credenciales de Twilio (Sandbox / Pruebas)
const accountSid = 'AC5648e5fafbe03547d3eedc11d4725e1'; 
const authToken = '89d08b05d217ee40f6fb24b0e778c65f';   // El Token de autenticación en vivo (de la izquierda)
const client = twilio(accountSid, authToken);

// Configuración de Multer para archivos PDF
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, 'uploads/'),
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + '-' + file.originalname);
    }
});
const upload = multer({ storage: storage });

app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Configuración de sesiones
app.use(session({
    secret: 'secreto_super_seguro_sistema',
    resave: false,
    saveUninitialized: true
}));

mongoose.connect(process.env.MONGO_URI).then(() => console.log('✅ BD Conectada'));

// Middleware de seguridad admin
function verificarAdmin(req, res, next) {
    if (req.session && req.session.esAdmin) {
        return next();
    }
    res.redirect('/');
}

// Login de Administradores
app.post('/login', (req, res) => {
    const { usuario, contrasena } = req.body;
    const adminsValidos = [
        { user: SaraL, pass: 'clave123' },
        { user: 'AngelD', pass: 'clave456' }
    ];

    const esValido = adminsValidos.find(a => a.user === usuario && a.pass === contrasena);
    if (esValido) {
        req.session.esAdmin = true;
        res.redirect('/listar-incapacidades');
    } else {
        res.send("<script>alert('Usuario o contraseña incorrectos'); window.location='/';</script>");
    }
});

app.get('/logout', (req, res) => {
    req.session.destroy(() => res.redirect('/'));
});

// Guardar nueva incapacidad (Con notificación automática a WhatsApp)
app.post('/guardar-incapacidad', upload.single('archivoPdf'), async (req, res) => {
    try {
        const nuevaIncapacidad = new Incapacidad({
            empleado: req.body.empleado,
            motivo: req.body.motivo,
            fechaInicio: req.body.fechaInicio,
            fechaFin: req.body.fechaFin,
            comentarios: req.body.comentarios,
            archivoPdf: req.file ? req.file.filename : '',
            estado: 'Pendiente'
        });
        await nuevaIncapacidad.save();

        // Enviar notificación automática por WhatsApp
        try {
          await client.messages.create({
    body: `Nueva incapacidad registrada por: ${req.body.empleado}. Motivo: ${req.body.motivo}.`,
    from: 'whatsapp:+14155238886',
    to: 'whatsapp:+5212222099376'
});
            console.log('📲 Notificación de WhatsApp enviada con éxito.');
        } catch (errorNotif) {
            console.error('Error al enviar la notificación de WhatsApp:', errorNotif);
        }

        res.send("<script>alert('¡Incapacidad registrada con éxito!'); window.location='/formulario.html';</script>");
    } catch (e) {
        console.error(e);
        res.status(500).send("Error al guardar");
    }
});

// Panel de Administración (Con Buscador, Filtros de Estatus y Exportación a CSV)
app.get('/listar-incapacidades', verificarAdmin, async (req, res) => {
    try {
        const busqueda = req.query.busqueda || '';
        const filtroQuery = busqueda ? { empleado: { $regex: busqueda, $options: 'i' } } : {};
        
        const lista = await Incapacidad.find(filtroQuery).sort({ createdAt: -1 });
        
        let html = `
        <!DOCTYPE html>
        <html lang="es">
        <head>
            <meta charset="UTF-8">
            <title>Panel de Administración</title>
            <style>
                :root { --primary: #ff9800; --bg: #fffbf2; }
                body { font-family: 'Segoe UI', sans-serif; background-color: var(--bg); padding: 30px; }
                .container { max-width: 1100px; background: white; padding: 30px; border-radius: 15px; box-shadow: 0 4px 15px rgba(255,152,0,0.2); margin: auto; border-top: 5px solid var(--primary); }
                h1 { color: #555; text-align: center; margin-bottom: 20px; }
                .top-bar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; gap: 10px; flex-wrap: wrap; }
                .search-box { display: flex; gap: 8px; }
                .search-box input { padding: 8px 12px; border: 1px solid #ddd; border-radius: 8px; width: 250px; }
                .btn { padding: 6px 12px; border-radius: 6px; text-decoration: none; font-size: 0.85em; font-weight: bold; display: inline-block; border: none; cursor: pointer; }
                .btn-primary { background-color: var(--primary); color: white; }
                .btn-primary:hover { background-color: #e68900; }
                .btn-pdf { background-color: #e0f2fe; color: #0284c7; }
                .btn-csv { background-color: #dcfce7; color: #16a34a; }
                .btn-edit { background-color: #fef3c7; color: #d97706; }
                .btn-del { background-color: #fee2e2; color: #dc2626; }
                table { width: 100%; border-collapse: collapse; margin-top: 10px; }
                th, td { padding: 10px; text-align: left; border-bottom: 1px solid #eee; font-size: 0.9em; color: #444; }
                th { background-color: #fff3e0; color: #e65100; }
                tr:hover { background-color: #fffdf9; }
                select.status-select { padding: 5px; border-radius: 5px; border: 1px solid #ccc; font-weight: bold; }
                .nav-links { display: flex; justify-content: space-between; margin-top: 25px; align-items: center; }
                .nav-links a { color: var(--primary); text-decoration: none; font-weight: bold; }
                .btn-logout { background-color: #fee2e2; color: #dc2626; padding: 8px 15px; border-radius: 8px; }
            </style>
        </head>
        <body>
            <div class="container">
                <h1>Panel de Administración - Incapacidades</h1>
                
                <div class="top-bar">
                    <form action="/listar-incapacidades" method="GET" class="search-box">
                        <input type="text" name="busqueda" placeholder="Buscar por empleado..." value="${busqueda}">
                        <button type="submit" class="btn btn-primary">Buscar</button>
                        ${busqueda ? '<a href="/listar-incapacidades" class="btn" style="background:#eee; color:#333;">Limpiar</a>' : ''}
                    </form>
                    <a href="/exportar-csv" class="btn btn-csv">📥 Descargar Reporte CSV</a>
                </div>

                <table>
                    <tr>
                        <th>Empleado</th>
                        <th>Motivo</th>
                        <th>Inicio</th>
                        <th>Fin</th>
                        <th>Estatus</th>
                        <th>PDF</th>
                        <th>Acciones</th>
                    </tr>`;

        lista.forEach(i => {
            const fInicio = i.fechaInicio ? new Date(i.fechaInicio).toLocaleDateString() : '';
            const fFin = i.fechaFin ? new Date(i.fechaFin).toLocaleDateString() : '';
            
            html += `<tr>
                        <td><b>${i.empleado}</b></td>
                        <td>${i.motivo}</td>
                        <td>${fInicio}</td>
                        <td>${fFin}</td>
                        <td>
                            <form action="/actualizar-estado/${i._id}" method="POST" style="display:inline;">
                                <select name="estado" class="status-select" onchange="this.form.submit()">
                                    <option value="Pendiente" ${i.estado === 'Pendiente' ? 'selected' : ''}>Pendiente</option>
                                    <option value="Aprobada" ${i.estado === 'Aprobada' ? 'selected' : ''}>Aprobada</option>
                                    <option value="Rechazada" ${i.estado === 'Rechazada' ? 'selected' : ''}>Rechazada</option>
                                </select>
                            </form>
                        </td>
                        <td>${i.archivoPdf ? `<a href="/uploads/${i.archivoPdf}" download="Incapacidad_${i.empleado}.pdf" class="btn btn-pdf">PDF</a>` : 'Sin PDF'}</td>
                        <td>
                            <a href="/editar/${i._id}" class="btn btn-edit">Editar</a>
                            <a href="/eliminar/${i._id}" class="btn btn-del" onclick="return confirm('¿Seguro que deseas eliminar este registro?');">Eliminar</a>
                        </td>
                    </tr>`;
        });

        html += `</table>
                <div class="nav-links">
                    <a href="/formulario.html">← Ir al formulario de registro</a>
                    <a href="/logout" class="btn-logout">Cerrar Sesión</a>
                </div>
            </div>
        </body>
        </html>`;

        res.send(html);
    } catch (error) {
        res.status(500).send("Error al cargar la lista");
    }
});

// Ruta para cambiar el estatus de la incapacidad
app.post('/actualizar-estado/:id', verificarAdmin, async (req, res) => {
    try {
        await Incapacidad.findByIdAndUpdate(req.params.id, { estado: req.body.estado });
        res.redirect('/listar-incapacidades');
    } catch (e) {
        res.status(500).send("No se pudo actualizar el estado");
    }
});

// Ruta para mostrar formulario de edición
app.get('/editar/:id', verificarAdmin, async (req, res) => {
    try {
        const incapacidad = await Incapacidad.findById(req.params.id);
        if (!incapacidad) return res.send("Registro no encontrado");

        res.send(`
            <!DOCTYPE html>
            <html lang="es">
            <head>
                <meta charset="UTF-8">
                <title>Editar Incapacidad</title>
                <style>
                    body { font-family: 'Segoe UI', sans-serif; background-color: #fffbf2; padding: 40px; }
                    .container { max-width: 500px; background: white; padding: 30px; border-radius: 12px; box-shadow: 0 4px 15px rgba(255,152,0,0.2); margin: auto; border-top: 5px solid #ff9800; }
                    h2 { color: #333; text-align: center; }
                    label { display: block; margin-top: 15px; font-weight: bold; color: #555; }
                    input, select, textarea { width: 100%; padding: 8px; margin-top: 5px; border: 1px solid #ddd; border-radius: 6px; box-sizing: border-box; }
                    button { margin-top: 20px; width: 100%; background: #ff9800; color: white; border: none; padding: 10px; border-radius: 6px; font-weight: bold; cursor: pointer; }
                    button:hover { background: #e68900; }
                    .back { display: block; text-align: center; margin-top: 15px; color: #666; text-decoration: none; }
                </style>
            </head>
            <body>
                <div class="container">
                    <h2>Editar Incapacidad</h2>
                    <form action="/actualizar/${incapacidad._id}" method="POST">
                        <label>Empleado:</label>
                        <input type="text" name="empleado" value="${incapacidad.empleado}" required>
                        
                        <label>Motivo:</label>
                        <input type="text" name="motivo" value="${incapacidad.motivo}" required>
                        
                        <label>Fecha Inicio:</label>
                        <input type="date" name="fechaInicio" value="${incapacidad.fechaInicio ? incapacidad.fechaInicio.toISOString().split('T')[0] : ''}" required>
                        
                        <label>Fecha Fin:</label>
                        <input type="date" name="fechaFin" value="${incapacidad.fechaFin ? incapacidad.fechaFin.toISOString().split('T')[0] : ''}" required>
                        
                        <label>Comentarios:</label>
                        <textarea name="comentarios">${incapacidad.comentarios || ''}</textarea>
                        
                        <button type="submit">Guardar Cambios</button>
                    </form>
                    <a href="/listar-incapacidades" class="back">← Cancelar y volver</a>
                </div>
            </body>
            </html>
        `);
    } catch (e) {
        res.status(500).send("Error al cargar la edición");
    }
});

// Ruta para procesar la actualización del registro
app.post('/actualizar/:id', verificarAdmin, async (req, res) => {
    try {
        const { empleado, motivo, fechaInicio, fechaFin, comentarios } = req.body;
        await Incapacidad.findByIdAndUpdate(req.params.id, {
            empleado,
            motivo,
            fechaInicio,
            fechaFin,
            comentarios
        });
        res.redirect('/listar-incapacidades');
    } catch (e) {
        res.status(500).send("No se pudo actualizar el registro");
    }
});

// Ruta para exportar registros a CSV (Excel)
app.get('/exportar-csv', verificarAdmin, async (req, res) => {
    try {
        const lista = await Incapacidad.find().sort({ createdAt: -1 });
        let csv = 'Empleado,Motivo,Fecha Inicio,Fecha Fin,Estado,Comentarios\n';
        
        lista.forEach(i => {
            const fInicio = i.fechaInicio ? new Date(i.fechaInicio).toLocaleDateString() : '';
            const fFin = i.fechaFin ? new Date(i.fechaFin).toLocaleDateString() : '';
            csv += `"${i.empleado}","${i.motivo}","${fInicio}","${fFin}","${i.estado}","${i.comentarios || ''}"\n`;
        });

        res.header('Content-Type', 'text/csv');
        res.attachment('reporte_incapacidades.csv');
        res.send(csv);
    } catch (e) {
        res.status(500).send("Error al generar el reporte CSV");
    }
});

// Ruta para eliminar registro y su archivo PDF asociado
app.get('/eliminar/:id', verificarAdmin, async (req, res) => {
    try {
        const incapacidad = await Incapacidad.findById(req.params.id);
        if (incapacidad && incapacidad.archivoPdf) {
            const rutaArchivo = path.join(__dirname, 'uploads', incapacidad.archivoPdf);
            if (fs.existsSync(rutaArchivo)) fs.unlinkSync(rutaArchivo);
        }
        await Incapacidad.findByIdAndDelete(req.params.id);
        res.redirect('/listar-incapacidades');
    } catch (error) {
        res.status(500).send("No se pudo eliminar el registro");
    }
});

app.listen(3000, () => console.log('Servidor en http://localhost:3000'));