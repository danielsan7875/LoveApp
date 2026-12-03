import { StatusBar } from 'expo-status-bar';
import React, { useState, useRef, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Image,
  Animated,
  Modal,
  Alert
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useSelector } from 'react-redux';
import { useForm, Controller } from 'react-hook-form';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import api, { enviarMensajeAsesor } from '../services/api';
import AlertModal from '../componentes/ModalAlert';
import ModalProducto from '../componentes/Modal';

const MAX_IMAGE_BYTES = 2.8 * 1024 * 1024;
const MAX_IMAGE_DATA_URL_LENGTH = 4 * 1024 * 1024;
const CLAVE_LIMITE_INVITADO = 'limite_asesor_invitado';
const MAXIMO_MENSAJES_INVITADO = 3;
const DURACION_BLOQUEO_INVITADO = 4 * 60 * 60 * 1000;

function renderizarTextoConEnlaces(texto, productos, onPressProducto) {
  const candidatos = productos
    .slice()
    .sort((a, b) => b.nombre.length - a.nombre.length);
  const textoBusqueda = texto.toLocaleLowerCase('es');
  const esCaracterDePalabra = (caracter) => /[a-zA-Z0-9áéíóúÁÉÍÓÚñÑüÜ]/.test(caracter);
  const segmentos = [];
  let posicionActual = 0;

  while (posicionActual < texto.length) {
    let coincidencia = null;

    candidatos.forEach((producto) => {
      const nombreBusqueda = producto.nombre.toLocaleLowerCase('es');
      let posicion = textoBusqueda.indexOf(nombreBusqueda, posicionActual);
      while (posicion !== -1) {
        const fin = posicion + producto.nombre.length;
        const caracterAnterior = posicion > 0 ? texto[posicion - 1] : '';
        const caracterSiguiente = fin < texto.length ? texto[fin] : '';
        if (
          (!caracterAnterior || !esCaracterDePalabra(caracterAnterior)) &&
          (!caracterSiguiente || !esCaracterDePalabra(caracterSiguiente))
        ) {
          break;
        }
        posicion = textoBusqueda.indexOf(nombreBusqueda, posicion + 1);
      }

      if (
        posicion !== -1 &&
        (!coincidencia ||
          posicion < coincidencia.posicion ||
          (posicion === coincidencia.posicion && producto.nombre.length > coincidencia.producto.nombre.length))
      ) {
        coincidencia = { posicion, producto };
      }
    });

    if (!coincidencia) break;

    if (coincidencia.posicion > posicionActual) {
      segmentos.push({
        texto: texto.slice(posicionActual, coincidencia.posicion),
      });
    }

    segmentos.push({
      texto: texto.slice(
        coincidencia.posicion,
        coincidencia.posicion + coincidencia.producto.nombre.length
      ),
      producto: coincidencia.producto,
    });
    posicionActual = coincidencia.posicion + coincidencia.producto.nombre.length;
  }

  if (posicionActual < texto.length) {
    segmentos.push({ texto: texto.slice(posicionActual) });
  }

  return segmentos.map((segmento, index) => (
    <Text
      key={`${segmento.producto?.id ?? 'texto'}-${index}`}
      style={segmento.producto ? styles.productLink : undefined}
      onPress={segmento.producto ? () => onPressProducto(segmento.producto) : undefined}
    >
      {segmento.texto}
    </Text>
  ));
}

const getImageMimeType = (uri) => {
  const extension = uri.split(/[?#]/)[0].split('.').pop()?.toLowerCase();
  const mimeTypes = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    avif: 'image/avif',
  };
  return mimeTypes[extension] || 'image/jpeg';
};

const Asesor = () => {
  const navigation = useNavigation();
  const estadoAutenticacion = useSelector((state) => state.auth);
  const autenticacionCargada = estadoAutenticacion?.status !== 'loading';
  const sesionActiva = Boolean(estadoAutenticacion?.isLogged && estadoAutenticacion?.token);
  const { control, handleSubmit, reset, watch, setValue } = useForm({
    defaultValues: {
      mensaje: '',
      imagenes: []
    }
  });

  const imagenesSeleccionadas = watch('imagenes');
  const textoMensaje = watch('mensaje');

  const [estaEscribiendo, EstaEscribiendoState] = useState(false);
  const [chatList, setChatList] = useState([
    { 
      id: 1, 
      remitente: 'ia', 
      texto: '¡Hola! Soy Angel, Asesor de Belleza. ¿En qué puedo ayudarte hoy?' 
    }
  ]);
  const [respuestaAnimandose, setRespuestaAnimandose] = useState(null);
  const [caracteresVisibles, setCaracteresVisibles] = useState(0);
  const [productoSeleccionado, setProductoSeleccionado] = useState(null);
  const [modalProductoVisible, setModalProductoVisible] = useState(false);
  
  // Estados para modales
  const [imagenModalVisible, setImagenModalVisible] = useState(false);
  const [imagenSeleccionadaModal, setImagenSeleccionadaModal] = useState(null);
  const [infoModalVisible, setInfoModalVisible] = useState(false); // Modal de Info del Asesor
  const [modalLimiteVisible, setModalLimiteVisible] = useState(false);
  const [mensajeModalLimite, setMensajeModalLimite] = useState('');
  const [irAInicioSesionAlCerrar, setIrAInicioSesionAlCerrar] = useState(false);
  const [limiteInvitadoCargado, setLimiteInvitadoCargado] = useState(false);
  const [errorLimiteInvitado, setErrorLimiteInvitado] = useState(false);
  const [usoInvitado, setUsoInvitado] = useState({ mensajesUsados: 0, bloqueadoHasta: 0 });

  const scrollViewRef = useRef(null);
  const envioEnCursoRef = useRef(false);
  const productosCatalogoRef = useRef(null);
  const cargaCatalogoRef = useRef(null);

  const abrirProductoRecomendado = async (productoRecomendado) => {
    try {
      if (!productosCatalogoRef.current) {
        if (!cargaCatalogoRef.current) {
          cargaCatalogoRef.current = api.fetchProductos('activos')
            .then((data) => {
              if (data?.respuesta !== 1 || !Array.isArray(data.productos)) {
                throw new Error('No se pudo cargar el catálogo de productos.');
              }
              productosCatalogoRef.current = data.productos;
              return data.productos;
            })
            .finally(() => {
              cargaCatalogoRef.current = null;
            });
        }
        await cargaCatalogoRef.current;
      }

      const producto = productosCatalogoRef.current.find(
        (item) => String(item.id_producto ?? item.id) === String(productoRecomendado.id)
      );
      if (!producto) {
        throw new Error('El producto recomendado ya no está disponible.');
      }

      setProductoSeleccionado(producto);
      setModalProductoVisible(true);
    } catch (error) {
      console.warn('Error abriendo un producto recomendado:', error);
      Alert.alert(
        'Producto no disponible',
        error instanceof Error ? error.message : 'No se pudo abrir el producto.'
      );
    }
  };

  useEffect(() => {
    let componenteActivo = true;

    const cargarUsoInvitado = async () => {
      try {
        const valorGuardado = await AsyncStorage.getItem(CLAVE_LIMITE_INVITADO);
        const datosGuardados = valorGuardado ? JSON.parse(valorGuardado) : {};
        const bloqueoGuardadoHasta = Number(datosGuardados?.bloqueadoHasta) || 0;
        const bloqueoExpirado =
          bloqueoGuardadoHasta > 0 && bloqueoGuardadoHasta <= Date.now();
        const bloqueadoHasta = bloqueoExpirado ? 0 : bloqueoGuardadoHasta;
        const mensajesUsados = bloqueoExpirado
          ? 0
          : Number(datosGuardados?.mensajesUsados) || 0;

        if (componenteActivo) {
          setUsoInvitado({ mensajesUsados, bloqueadoHasta });
        }
      } catch (error) {
        console.warn('Error cargando el límite de mensajes del asesor:', error);
        if (componenteActivo) {
          setErrorLimiteInvitado(true);
        }
      } finally {
        if (componenteActivo) setLimiteInvitadoCargado(true);
      }
    };

    cargarUsoInvitado();
    return () => {
      componenteActivo = false;
    };
  }, []);

  // Animaciones  "escribiendo..."
  const punto1 = useRef(new Animated.Value(0)).current;
  const punto2 = useRef(new Animated.Value(0)).current;
  const punto3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let animacion;
    if (estaEscribiendo) {
      const crearAnimacionPunto = (animValue, delay) => {
        return Animated.loop(
          Animated.sequence([
            Animated.delay(delay),
            Animated.timing(animValue, {
              toValue: 1,
              duration: 300,
              useNativeDriver: true,
            }),
            Animated.timing(animValue, {
              toValue: 0,
              duration: 300,
              useNativeDriver: true,
            }),
            Animated.delay(300),
          ])
        );
      };

      animacion = Animated.parallel([
        crearAnimacionPunto(punto1, 0),
        crearAnimacionPunto(punto2, 150),
        crearAnimacionPunto(punto3, 300),
      ]);

      animacion.start();
    } else {
      punto1.setValue(0);
      punto2.setValue(0);
      punto3.setValue(0);
    }

    return () => {
      if (animacion) animacion.stop();
    };
  }, [estaEscribiendo]);

  useEffect(() => {
    if (!respuestaAnimandose) {
      setCaracteresVisibles(0);
      return undefined;
    }

    let caracteres = 0;
    const totalCaracteres = Array.from(respuestaAnimandose.texto).length;
    const intervalo = setInterval(() => {
      caracteres += 1;
      setCaracteresVisibles(caracteres);

      if (caracteres >= totalCaracteres) {
        clearInterval(intervalo);
        setRespuestaAnimandose(null);
      }
    }, 18);

    return () => clearInterval(intervalo);
  }, [respuestaAnimandose]);

  const seleccionarImagenGaleria = async () => {
    const espaciosDisponibles = 3 - imagenesSeleccionadas.length;
    if (espaciosDisponibles <= 0) {
      alert('Solo puedes adjuntar un máximo de 3 imágenes.');
      return;
    }

    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permissionResult.granted) {
      alert('Se requieren permisos para acceder a la galería.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'], 
      allowsEditing: false, 
      allowsMultipleSelection: true, 
      selectionLimit: espaciosDisponibles, 
      quality: 0.8,
    });

    if (!result.canceled && result.assets && result.assets.length > 0) {
      const imagenesValidas = [];
      let imagenesRechazadas = 0;

      result.assets.forEach((asset) => {
        if (asset.fileSize && asset.fileSize > MAX_IMAGE_BYTES) {
          imagenesRechazadas++;
        } else {
          imagenesValidas.push({
            uri: asset.uri,
            mimeType: asset.mimeType || getImageMimeType(asset.uri),
          });
        }
      });

      if (imagenesRechazadas > 0) {
        alert('Alguna imagen supera el límite de 2.8 MB y no fue agregada.');
      }

      if (imagenesValidas.length > 0) {
        const nuevasImagenes = [...imagenesSeleccionadas, ...imagenesValidas].slice(0, 3);
        setValue('imagenes', nuevasImagenes);
      }
    }
  };

  // Función para tomar foto directamente con la cámara
  const tomarFotoCamara = async () => {
    if (imagenesSeleccionadas.length >= 3) {
      alert('Solo puedes adjuntar un máximo de 3 imágenes.');
      return;
    }

    const permissionResult = await ImagePicker.requestCameraPermissionsAsync();
    if (!permissionResult.granted) {
      alert('Se requieren permisos para acceder a la cámara.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.8,
    });

    if (!result.canceled && result.assets && result.assets.length > 0) {
      const asset = result.assets[0];

      if (asset.fileSize && asset.fileSize > MAX_IMAGE_BYTES) {
        alert('La foto supera el límite de 2.8 MB y no fue agregada.');
        return;
      }

      const nuevasImagenes = [...imagenesSeleccionadas, {
        uri: asset.uri,
        mimeType: asset.mimeType || getImageMimeType(asset.uri),
      }].slice(0, 3);
      setValue('imagenes', nuevasImagenes);
    }
  };

  const removerImagen = (indexParaRemover) => {
    const nuevasImagenes = imagenesSeleccionadas.filter((_, index) => index !== indexParaRemover);
    setValue('imagenes', nuevasImagenes);
  };

  const convertirImagenDataUrl = async ({ uri, mimeType }) => {
    let contenidoBase64;
    let tipo = mimeType || getImageMimeType(uri);

    if (uri.startsWith('data:')) {
      const coincidencia = uri.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
      if (!coincidencia) throw new Error('El formato de una imagen no es válido.');
      tipo = coincidencia[1];
      contenidoBase64 = uri.slice(uri.indexOf(',') + 1);
    } else if (Platform.OS === 'web') {
      const response = await fetch(uri);
      if (!response.ok) throw new Error('No se pudo leer una imagen seleccionada.');
      const blob = await response.blob();
      tipo = blob.type || tipo;
      contenidoBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.onerror = () => reject(new Error('No se pudo procesar una imagen seleccionada.'));
        reader.readAsDataURL(blob);
      });
    } else {
      contenidoBase64 = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
    }

    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'].includes(tipo)) {
      throw new Error('El formato de imagen no es compatible.');
    }

    const dataUrl = `data:${tipo};base64,${contenidoBase64}`;
    if (dataUrl.length > MAX_IMAGE_DATA_URL_LENGTH) {
      throw new Error('Una imagen procesada supera el tamaño máximo permitido.');
    }
    return dataUrl;
  };

  // ENVIAR LA PETICION DE CONSULTA
  const onSubmit = async (data) => {
    if (!data.mensaje.trim() && data.imagenes.length === 0) return;
    if (estaEscribiendo || respuestaAnimandose || envioEnCursoRef.current) return;
    if (!autenticacionCargada) return;

    if (!sesionActiva) {
      if (!limiteInvitadoCargado) return;
      if (errorLimiteInvitado) {
        setMensajeModalLimite(
          'No pudimos verificar el límite de mensajes de invitado. Inicia sesión para continuar usando el asesor.'
        );
        setIrAInicioSesionAlCerrar(true);
        setModalLimiteVisible(true);
        return;
      }

      if (usoInvitado.bloqueadoHasta > Date.now()) {
        const horasRestantes = Math.ceil(
          (usoInvitado.bloqueadoHasta - Date.now()) / (60 * 60 * 1000)
        );
        setMensajeModalLimite(
          `Ya usaste tus ${MAXIMO_MENSAJES_INVITADO} mensajes como invitado. Inicia sesión para seguir conversando sin límite o vuelve en aproximadamente ${horasRestantes} hora(s).`
        );
        setIrAInicioSesionAlCerrar(true);
        setModalLimiteVisible(true);
        return;
      }
    }

    envioEnCursoRef.current = true;

    const mensaje = data.mensaje.trim() || 'Recomiéndame según la imagen que envié';
    const nuevoMensajeUsuario = {
      id: Date.now(),
      remitente: 'usuario',
      texto: mensaje,
      imagenes: data.imagenes.map((imagen) => imagen.uri)
    };

    setChatList((prev) => [...prev, nuevoMensajeUsuario]);
    reset({ mensaje: '', imagenes: [] });
    EstaEscribiendoState(true);

    try {
      const imagenes = await Promise.all(data.imagenes.map(convertirImagenDataUrl));

      if (!sesionActiva) {
        const bloqueoExpirado =
          usoInvitado.bloqueadoHasta > 0 && usoInvitado.bloqueadoHasta <= Date.now();
        const mensajesPrevios = bloqueoExpirado ? 0 : usoInvitado.mensajesUsados;
        const mensajesUsados = mensajesPrevios + 1;
        const bloqueadoHasta =
          mensajesUsados >= MAXIMO_MENSAJES_INVITADO
            ? Date.now() + DURACION_BLOQUEO_INVITADO
            : 0;
        const nuevoUsoInvitado = { mensajesUsados, bloqueadoHasta };

        try {
          await AsyncStorage.setItem(
            CLAVE_LIMITE_INVITADO,
            JSON.stringify(nuevoUsoInvitado)
          );
        } catch (error) {
          console.warn('Error guardando el límite de mensajes del asesor:', error);
          setErrorLimiteInvitado(true);
          setMensajeModalLimite(
            'No pudimos guardar tu límite de mensajes. Inicia sesión para continuar usando el asesor.'
          );
          setIrAInicioSesionAlCerrar(true);
          setModalLimiteVisible(true);
          setChatList((prev) => prev.filter((item) => item.id !== nuevoMensajeUsuario.id));
          reset({ mensaje: data.mensaje, imagenes: data.imagenes });
          return;
        }

        setUsoInvitado(nuevoUsoInvitado);
      }

      const historial = chatList
        .filter((item) => item.texto && ['usuario', 'ia'].includes(item.remitente))
        .slice(-12)
        .map((item) => ({
          role: item.remitente === 'usuario' ? 'user' : 'assistant',
          content: item.texto,
        }));
      const resultado = await enviarMensajeAsesor({ mensaje, historial, imagenes });

      const respuesta = {
        id: Date.now() + 1,
        remitente: 'ia',
        texto: resultado.respuesta,
        productos: resultado.productos,
      };
      setChatList((prev) => [...prev, respuesta]);
      setRespuestaAnimandose(respuesta);
    } catch (error) {
      const detalle = error instanceof Error ? error.message : 'Error inesperado.';
      const respuestaError = {
        id: Date.now() + 1,
        remitente: 'ia',
        texto: `No pude conectar con Ángel: ${detalle}`,
      };
      setChatList((prev) => [...prev, respuestaError]);
      setRespuestaAnimandose(respuestaError);
    } finally {
      EstaEscribiendoState(false);
      envioEnCursoRef.current = false;
    }
  };

  const cerrarModalLimite = () => {
    setModalLimiteVisible(false);
    if (irAInicioSesionAlCerrar) {
      setIrAInicioSesionAlCerrar(false);
      const navegadorPadre = navigation.getParent();
      if (navegadorPadre) {
        navegadorPadre.navigate('Login');
      } else {
        navigation.navigate('Login');
      }
    }
  };

  const abrirPrevisualizacionModal = (uri) => {
    setImagenSeleccionadaModal(uri);
    setImagenModalVisible(true);
  };

  const translateY1 = punto1.interpolate({ inputRange: [0, 1], outputRange: [0, -5] });
  const translateY2 = punto2.interpolate({ inputRange: [0, 1], outputRange: [0, -5] });
  const translateY3 = punto3.interpolate({ inputRange: [0, 1], outputRange: [0, -5] });
  const botonEnvioDeshabilitado =
    estaEscribiendo ||
    Boolean(respuestaAnimandose) ||
    !autenticacionCargada ||
    (!sesionActiva && !limiteInvitadoCargado);
  const bloqueoInvitadoActivo = usoInvitado.bloqueadoHasta > Date.now();
  const mensajesInvitadoRestantes = bloqueoInvitadoActivo
    ? 0
    : usoInvitado.bloqueadoHasta > 0
      ? MAXIMO_MENSAJES_INVITADO
      : Math.max(0, MAXIMO_MENSAJES_INVITADO - usoInvitado.mensajesUsados);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFF1F2" />
        
        <KeyboardAvoidingView 
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'} 
          style={styles.container}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0} 
        >
          {/* Header */}
          <View style={styles.asesorHeader}>
            <TouchableOpacity 
              style={styles.storyRingContainer} 
              onPress={() => setInfoModalVisible(true)}
              activeOpacity={0.8}
            >
              <View style={styles.avatarHeaderContainer}>
                <Image 
                  source={require('../assets/angel2.png')} 
                  style={styles.avatarImage} 
                />
              </View>
            </TouchableOpacity>

            <TouchableOpacity 
              style={styles.headerTextContainer} 
              onPress={() => setInfoModalVisible(true)}
              activeOpacity={0.7}
            >
              <Text style={styles.headerTitle}>Angel, Asesor de Belleza</Text>
              <Text style={styles.headerSubtitle}>Toca para más información</Text>
            </TouchableOpacity>
          </View>

          {/* Contenedor de la conversación */}
          <ScrollView
            ref={scrollViewRef}
            style={styles.chatScrollView}
            contentContainerStyle={styles.chatScrollContent}
            onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
            showsVerticalScrollIndicator={false}
          >
            {chatList.map((item) => {
              const textoVisible = item.id === respuestaAnimandose?.id
                ? Array.from(respuestaAnimandose.texto)
                    .slice(0, caracteresVisibles)
                    .join('')
                : item.texto;

              return (
                <View
                  key={item.id}
                  style={[
                    styles.bubbleRow,
                    item.remitente === 'usuario' ? styles.userRowAlign : styles.iaRowAlign
                  ]}
                >
                  {item.remitente === 'ia' && (
                    <View style={styles.avatarChatContainer}>
                      <Image 
                        source={require('../assets/angel2.png')} 
                        style={styles.avatarChatImage} 
                      />
                    </View>
                  )}

                  <View
                    style={[
                      styles.bubble,
                      item.remitente === 'usuario' ? styles.userBubble : styles.iaBubble
                    ]}
                  >
                    {/* Imágenes enviadas dentro de la burbuja */}
                    {item.imagenes && item.imagenes.length > 0 && (
                      <View style={styles.chatImagesContainer}>
                        {item.imagenes.map((imgUri, idx) => (
                          <TouchableOpacity 
                            key={idx} 
                            onPress={() => abrirPrevisualizacionModal(imgUri)}
                          >
                            <Image source={{ uri: imgUri }} style={styles.chatImageItem} />
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}

                    {textoVisible ? (
                      <Text
                        style={[
                          styles.bubbleText,
                          item.remitente === 'usuario' ? styles.userText : styles.iaText
                        ]}
                      >
                        {item.remitente === 'ia' && item.productos?.length
                          ? renderizarTextoConEnlaces(
                              textoVisible,
                              item.productos,
                              abrirProductoRecomendado
                            )
                          : textoVisible}
                      </Text>
                    ) : null}
                  </View>
                </View>
              );
            })}

            {/* Burbuja  "Escribiendo..." */}
            {estaEscribiendo && (
              <View style={[styles.bubbleRow, styles.iaRowAlign]}>
                <View style={styles.avatarChatContainer}>
                  <Image 
                    source={require('../assets/angel2.png')} 
                    style={styles.avatarChatImage} 
                  />
                </View>
                <View style={[styles.bubble, styles.iaBubble, styles.typingBubble]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Animated.View style={[styles.typingDot, { transform: [{ translateY: translateY1 }] }]} />
                    <Animated.View style={[styles.typingDot, { transform: [{ translateY: translateY2 }] }]} />
                    <Animated.View style={[styles.typingDot, { transform: [{ translateY: translateY3 }] }]} />
                  </View>
                </View>
              </View>
            )}
          </ScrollView>

          <ModalProducto
            visible={modalProductoVisible}
            onClose={() => setModalProductoVisible(false)}
            producto={productoSeleccionado}
          />

          {/* Modal */}
          <Modal visible={imagenModalVisible} transparent={true} animationType="fade">
            <View style={styles.modalBackground}>
              <TouchableOpacity 
                style={styles.modalCloseButton} 
                onPress={() => setImagenModalVisible(false)}
              >
                <Ionicons name="close-circle" size={36} color="#FFFFFF" />
              </TouchableOpacity>
              {imagenSeleccionadaModal && (
                <Image source={{ uri: imagenSeleccionadaModal }} style={styles.fullScreenImage} />
              )}
            </View>
          </Modal>

          {/* Modal  Asesor */}
          <Modal visible={infoModalVisible} transparent={true} animationType="slide">
            <View style={styles.cardModalOverlay}>
              <View style={styles.cardModalContainer}>
                {/* Botón X de cierre */}
                <TouchableOpacity 
                  style={styles.cardCloseBtn} 
                  onPress={() => setInfoModalVisible(false)}
                >
                  <Ionicons name="close" size={22} color="#666" />
                </TouchableOpacity>

                {/* Avatar  */}
                <View style={styles.cardStoryRing}>
                  <Image 
                    source={require('../assets/angel2.png')} 
                    style={styles.cardAvatarImage} 
                  />
                </View>

                <Text style={styles.cardTitle}>Asesor de Belleza IA</Text>
                <Text style={styles.cardSubtitle}>LoveMakeup C.A</Text>

                <View style={styles.badgeContainer}>
                  <Ionicons name="sparkles" size={14} color="#fdfdfd" />
                  <Text style={styles.badgeText}>Inteligencia Artificial</Text>
                </View>

                <Text style={styles.cardDescription}>
                  ¡Hola! Soy Angel tu asesor de belleza, especializado en productos de cosmética y cuidado personal. Mis recomendaciones son basadas en inteligencia artificial experta en el área de productos cosméticos.
                </Text>

                <View style={styles.featuresList}>
                  <View style={styles.featureItem}>
                    <Ionicons name="checkmark-circle" size={18} color="#D81B60" />
                    <Text style={styles.featureText}>Recomendaciones personalizadas</Text>
                  </View>
                  <View style={styles.featureItem}>
                    <Ionicons name="checkmark-circle" size={18} color="#D81B60" />
                    <Text style={styles.featureText}>Análisis de imágenes, tu rostro</Text>
                  </View>
                  <View style={styles.featureItem}>
                    <Ionicons name="checkmark-circle" size={18} color="#D81B60" />
                    <Text style={styles.featureText}>Atención 24/7</Text>
                  </View>
                </View>

                <TouchableOpacity 
                  style={styles.cardActionBtn} 
                  onPress={() => setInfoModalVisible(false)}
                >
                  <Text style={styles.cardActionBtnText}>Comenzar Consulta</Text>
                </TouchableOpacity>
              </View>
            </View>
          </Modal>

          <AlertModal
            visible={modalLimiteVisible}
            onClose={cerrarModalLimite}
            message={mensajeModalLimite}
            success={false}
          />

          {/*  */}
          <View style={styles.inputAreaContainer}>
            
         
            {imagenesSeleccionadas.length > 0 && (
              <View style={styles.previewContainer}>
                {imagenesSeleccionadas.map((imagen, index) => (
                  <View key={index} style={styles.previewThumbnailWrapper}>
                    <Image source={{ uri: imagen.uri }} style={styles.previewThumbnail} />
                    <TouchableOpacity 
                      style={styles.removeImageButton} 
                      onPress={() => removerImagen(index)}
                    >
                      <Ionicons name="close" size={12} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}

            <View style={styles.inputRow}>
              {/* Icono de Cámara */}
              <TouchableOpacity 
                style={styles.iconButton} 
                onPress={tomarFotoCamara}
              >
                <Ionicons name="camera" size={24} color="#D81B60" />
              </TouchableOpacity>

              {/* Icono de Galería */}
              <TouchableOpacity 
                style={styles.iconButton} 
                onPress={seleccionarImagenGaleria}
              >
                <Ionicons name="image" size={24} color="#D81B60" />
              </TouchableOpacity>

              {/* Barra para escribir controlada por React Hook Form */}
              <Controller
                control={control}
                name="mensaje"
                render={({ field: { onChange, onBlur, value } }) => (
                  <TextInput
                    style={styles.textInput}
                    placeholder="Escribe un mensaje..."
                    placeholderTextColor="#888888"
                    onBlur={onBlur}
                    onChangeText={onChange}
                    value={value}
                    multiline
                  />
                )}
              />

              {/* Botón enviar */}
              <TouchableOpacity 
                style={[
                  styles.sendButton,
                  ((!textoMensaje.trim() && imagenesSeleccionadas.length === 0) ||
                    botonEnvioDeshabilitado) && { opacity: 0.6 },
                ]} 
                onPress={handleSubmit(onSubmit)}
                disabled={botonEnvioDeshabilitado}
              >
                <Ionicons name="send" size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            {/* Aviso inferior */}
            <Text style={styles.disclaimerText}>
              Las respuestas son basadas en IA, pueden tener errores.
            </Text>
            {!sesionActiva && limiteInvitadoCargado && !errorLimiteInvitado && (
              <Text style={styles.disclaimerText}>
                {bloqueoInvitadoActivo
                  ? 'Límite de invitado activo. Inicia sesión para continuar.'
                  : `Te quedan ${mensajesInvitadoRestantes} mensajes como invitado. Inicia sesión para enviar sin límite.`}
              </Text>
            )}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  container: {
    flex: 1,
    backgroundColor: '#FFF1F2',
  },
  asesorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#FCE7F3',
  },

  storyRingContainer: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2,
    borderColor: '#D81B60', 
    padding: 2,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  avatarHeaderContainer: {
    width: '100%',
    height: '100%',
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#FCE7F3',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  headerTextContainer: {
    justifyContent: 'center',
    flex: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#D81B60',
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#888888',
  },

  chatScrollView: {
    flex: 1,
  },
  chatScrollContent: {
    paddingHorizontal: 14,
    paddingVertical: 16,
    paddingBottom: 20,
  },
  bubbleRow: {
    flexDirection: 'row',
    marginVertical: 6,
    alignItems: 'flex-end',
  },
  userRowAlign: {
    justifyContent: 'flex-end',
  },
  iaRowAlign: {
    justifyContent: 'flex-start',
  },
  avatarChatContainer: {
    width: 28,
    height: 28,
    borderRadius: 14,
    overflow: 'hidden',
    marginRight: 8,
    marginBottom: 2,
    borderWidth: 1,
    borderColor: '#D81B60',
    backgroundColor: '#FFF',
  },
  avatarChatImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  bubble: {
    maxWidth: '75%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
  },
  userBubble: {
    backgroundColor: '#D81B60',
    borderBottomRightRadius: 4,
  },
  iaBubble: {
    backgroundColor: '#FFFFFF',
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: '#FCE7F3',
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 20,
  },
  productLink: {
    color: '#D81B60',
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  userText: {
    color: '#FFFFFF',
  },
  iaText: {
    color: '#333333',
  },
  typingBubble: {
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  typingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#D81B60',
    marginHorizontal: 2,
  },
  chatImagesContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 6,
  },
  chatImageItem: {
    width: 70,
    height: 70,
    borderRadius: 8,
    resizeMode: 'cover',
  },
  previewContainer: {
    flexDirection: 'row',
    paddingVertical: 6,
    paddingHorizontal: 4,
    gap: 8,
  },
  previewThumbnailWrapper: {
    position: 'relative',
    width: 60,
    height: 60,
  },
  previewThumbnail: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D81B60',
    resizeMode: 'cover',
  },
  removeImageButton: {
    position: 'absolute',
    top: -4,
    right: -4,
    backgroundColor: '#000000aa',
    borderRadius: 10,
    width: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#FFFFFF',
  },
  modalBackground: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalCloseButton: {
    position: 'absolute',
    top: 40,
    right: 20,
    zIndex: 10,
  },
  fullScreenImage: {
    width: '90%',
    height: '80%',
    resizeMode: 'contain',
  },

  cardModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  cardModalContainer: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    position: 'relative',
  },
  cardCloseBtn: {
    position: 'absolute',
    top: 16,
    right: 16,
    padding: 4,
  },
  cardStoryRing: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 3,
    borderColor: '#D81B60',
    padding: 3,
    marginBottom: 12,
  },
  cardAvatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: 35,
    resizeMode: 'cover',
  },
  cardTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#D81B60',
  },
  cardSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    marginBottom: 10,
  },
  badgeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#D81B60',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
    marginBottom: 14,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#ffffff',
  },
  cardDescription: {
    fontSize: 13.5,
    color: '#4B5563',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 16,
  },
  featuresList: {
    width: '100%',
    gap: 10,
    marginBottom: 20,
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  featureText: {
    fontSize: 13,
    color: '#374151',
  },
  cardActionBtn: {
    width: '100%',
    backgroundColor: '#D81B60',
    paddingVertical: 12,
    borderRadius: 16,
    alignItems: 'center',
  },
  cardActionBtnText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 14,
  },

  inputAreaContainer: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: Platform.OS === 'ios' ? 20 : 55, 
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#FCE7F3',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  iconButton: {
    padding: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  textInput: {
    flex: 1,
    maxHeight: 100,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 14,
    color: '#1F2937',
  },
  sendButton: {
    backgroundColor: '#D81B60',
    borderRadius: 20,
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 4,
  },
  disclaimerText: {
    textAlign: 'center',
    fontSize: 11,
    color: '#6B7280',
    marginTop: 6,
  },
});

export default Asesor;