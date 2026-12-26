package dev.xuty.vitral.android

import android.content.ContentResolver
import android.content.ContentValues
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.system.Os
import android.system.OsConstants
import android.webkit.MimeTypeMap
import app.tauri.plugin.JSObject
import java.io.FileNotFoundException

/** The files of other applications, and the ones that Vitral downloads. In Android they have addresses, not paths */
class Files(private val resolver: ContentResolver) {
    /** To open them again in another visit. Android keeps the last 512 */
    fun remember(place: Uri) {
        try {
            resolver.takePersistableUriPermission(place, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (_: SecurityException) {
            // Whoever has it does not let: it can be uploaded now, and later it will have to be chosen again
        }
    }

    fun forget(place: Uri) {
        try {
            resolver.releasePersistableUriPermission(place, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (_: SecurityException) {
            // It was not there
        }
    }

    /** A photo or a video */
    fun isMedia(place: Uri) = try {
        resolver.getType(place)?.let { it.startsWith("image/") || it.startsWith("video/") } == true
    } catch (_: Exception) {
        false
    }

    /** A file or, of a folder, everything it has inside. What can not be read does not stop the rest */
    fun list(place: Uri): List<JSObject> = try {
        if (DocumentsContract.isTreeUri(place)) {
            val id = DocumentsContract.getTreeDocumentId(place)
            val name = resolver
                .query(DocumentsContract.buildDocumentUriUsingTree(place, id), null, null, null, null)
                ?.use { if (it.moveToFirst()) it.text(Document.COLUMN_DISPLAY_NAME) else null }

            mutableListOf<JSObject>().also { walk(place, id, name ?: "", 0, it) }
        } else {
            listOfNotNull(one(place))
        }
    } catch (_: Exception) {
        listOf()
    }

    private fun walk(tree: Uri, folder: String, path: String, depth: Int, found: MutableList<JSObject>) {
        val inside = mutableListOf<Pair<String, String>>()
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, folder)

        try {
            resolver.query(children, COLUMNS, null, null, null)?.use {
                while (it.moveToNext()) {
                    val id = it.text(Document.COLUMN_DOCUMENT_ID) ?: continue
                    val name = it.text(Document.COLUMN_DISPLAY_NAME) ?: continue
                    val kind = it.text(Document.COLUMN_MIME_TYPE) ?: ""

                    if (kind == Document.MIME_TYPE_DIR) {
                        inside.add(id to name)
                    } else {
                        found.add(
                            entry(
                                DocumentsContract.buildDocumentUriUsingTree(tree, id),
                                name,
                                path,
                                it.number(Document.COLUMN_SIZE) ?: continue,
                                it.number(Document.COLUMN_LAST_MODIFIED) ?: 0,
                                kind,
                            ),
                        )
                    }
                }
            }
        } catch (_: Exception) {
            return
        }

        if (depth < DEEPEST) {
            inside.sortedBy { (_, name) -> name }.forEach { (id, name) -> walk(tree, id, "$path/$name", depth + 1, found) }
        }
    }

    private fun one(place: Uri): JSObject? {
        var name: String? = null
        var size: Long? = null
        var modified: Long? = null

        resolver.query(place, null, null, null, null)?.use {
            if (it.moveToFirst()) {
                name = it.text(OpenableColumns.DISPLAY_NAME)
                size = it.number(OpenableColumns.SIZE)
                // The gallery has it in seconds
                modified = it.number(Document.COLUMN_LAST_MODIFIED)
                    ?: it.number(MediaStore.MediaColumns.DATE_MODIFIED)?.times(1000)
            }
        }

        // Not everybody says it, and some lie
        resolver.openFileDescriptor(place, "r")!!.use {
            val facts = Os.fstat(it.fileDescriptor)

            if (OsConstants.S_ISREG(facts.st_mode)) {
                size = facts.st_size
                modified = modified ?: (facts.st_mtime * 1000)
            }
        }

        return entry(
            place,
            name ?: place.lastPathSegment ?: "vitral",
            "",
            size ?: return null,
            modified ?: 0,
            resolver.getType(place) ?: "",
        )
    }

    private fun entry(place: Uri, name: String, path: String, size: Long, modified: Long, kind: String) =
        JSObject()
            .put("place", place.toString())
            .put("name", name)
            .put("path", path)
            .put("size", size)
            .put("modified", modified)
            .put("kind", kind)

    /** Its parts are read at the same time and in any order, so it has to be a real file */
    fun open(place: Uri, write: Boolean): Int {
        val file = resolver.openFileDescriptor(place, if (write) "rw" else "r")
            ?: throw FileNotFoundException(place.toString())

        file.use {
            Os.lseek(it.fileDescriptor, 0, OsConstants.SEEK_SET)

            return it.detachFd()
        }
    }

    /** In the folder of downloads. Nobody else sees it until it is whole */
    fun create(name: String): Uri {
        val kind = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            // With another one, Android would add its extension to the name
            put(MediaStore.MediaColumns.MIME_TYPE, kind ?: "application/octet-stream")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }

        return resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: throw FileNotFoundException(name)
    }

    /** Returns the name it has: Android gives another one if there was already one like it */
    fun finish(place: Uri): String {
        val values = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }

        if (resolver.update(place, values, null, null) != 1) {
            throw FileNotFoundException(place.toString())
        }

        return resolver.query(place, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        } ?: throw FileNotFoundException(place.toString())
    }

    fun delete(place: Uri) {
        resolver.delete(place, null, null)
    }

    private fun Cursor.text(column: String) = getColumnIndex(column).takeIf { it >= 0 && !isNull(it) }?.let(::getString)

    private fun Cursor.number(column: String) = getColumnIndex(column).takeIf { it >= 0 && !isNull(it) }?.let(::getLong)

    private companion object {
        /** Of a folder inside another. Deeper is a mistake of somebody */
        const val DEEPEST = 64
        val COLUMNS = arrayOf(
            Document.COLUMN_DOCUMENT_ID,
            Document.COLUMN_DISPLAY_NAME,
            Document.COLUMN_MIME_TYPE,
            Document.COLUMN_SIZE,
            Document.COLUMN_LAST_MODIFIED,
        )
    }
}
