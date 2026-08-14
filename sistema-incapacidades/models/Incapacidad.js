const mongoose = require('mongoose');

const incapacidadSchema = new mongoose.Schema({
    empleado: { type: String, required: true },
    motivo: { type: String, required: true },
    fechaInicio: { type: Date, required: true },
    fechaFin: { type: Date, required: true },
    comentarios: { type: String },
    archivoPdf: { type: String },
    estado: { type: String, default: 'Pendiente' } // Nuevo campo de estatus
}, { timestamps: true });

module.exports = mongoose.model('Incapacidad', incapacidadSchema);