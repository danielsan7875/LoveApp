import React from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export default function ModalSinConexion({ visible, reintentando, onReintentar }) {
  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={() => {}}
    >
      <View style={styles.overlay}>
        <View style={styles.contenido}>
          <View style={styles.icono}>
            <Ionicons name="cloud-offline-outline" size={38} color="#D81B60" />
          </View>
          <Text style={styles.titulo}>Sin conexión a internet</Text>
          <Text style={styles.mensaje}>
            Revisa tu conexión e inténtalo de nuevo.
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.boton, reintentando && styles.botonDeshabilitado]}
            onPress={onReintentar}
            disabled={reintentando}
          >
            {reintentando ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.textoBoton}>Reintentar</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  contenido: {
    width: '100%',
    maxWidth: 380,
    alignItems: 'center',
    padding: 28,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
  },
  icono: {
    width: 76,
    height: 76,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
    borderRadius: 38,
    backgroundColor: '#FDE8EC',
  },
  titulo: {
    color: '#222222',
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
  mensaje: {
    marginTop: 10,
    marginBottom: 22,
    color: '#666666',
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
  },
  boton: {
    minHeight: 48,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 10,
    backgroundColor: '#D81B60',
  },
  botonDeshabilitado: {
    opacity: 0.75,
  },
  textoBoton: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
});
