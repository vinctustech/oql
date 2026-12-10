package com.vinctus.oql

trait PGDataSource extends SQLDataSource {

  val host: String
  val port: Int
  val database: String
  val user: String
  val password: String

  def mapType(typ: TypeSpecifier): String =
    typ match {
      case TextType              => "TEXT"
      case IntegerType           => "INTEGER"
      case BooleanType           => "BOOLEAN"
      case BigintType            => "BIGINT"
      case DecimalType(p, s)     => s"NUMERIC($p, $s)"
      case DateType              => "DATE"
      case TimeType              => "TIME"
      case IntervalType          => "INTERVAL"
      case FloatType             => "DOUBLE PRECISION"
      case UUIDType              => "UUID"
      case TimestampType         => "TIMESTAMP WITHOUT TIME ZONE"
      case ArrayType(elemType)   => mapType(elemType) + "[]"
      case JSONType | JSONBType   => "JSONB"
      case EnumType(name, _)     => s"\"$name\""
      case ManyToOneType(entity) => mapType(entity.pk.get.typ)
    }

  // An enum column's database type may be named differently from the enum, or be plain text, so the cell
  // travels as text and the table's own row type converts it to whatever the column actually is
  override def valueCastType(typ: TypeSpecifier): Option[String] =
    typ match {
      case EnumType(_, _) => Some("TEXT")
      case _              => Some(mapType(typ))
    }

  override def valuesAssignment(table: String, column: String, typ: TypeSpecifier, cell: String): String =
    typ match {
      case EnumType(_, _) =>
        // The statement's identifiers are unquoted, so the column's name is its lower-cased form
        s"(jsonb_populate_record(NULL::$table, jsonb_build_object('${column.toLowerCase}', $cell))).$column"
      case _ => cell
    }

  def mapPKType(typ: TypeSpecifier): String =
    typ match {
      case IntegerType => "SERIAL"
      case BigintType  => "BIGSERIAL"
      case _: Datatype => mapType(typ)
    }

  def reverseMapType(typ: String): Datatype =
    typ match {
      case "timestamp without time zone" | "timestamp with time zone" => TimestampType
      case "uuid"                           => UUIDType
      case "integer" | "smallint"           => IntegerType
      case "bigint"                         => BigintType
      case "time" | "time without time zone" | "time with time zone" => TimeType
      case "date"                           => DateType
      case "interval"                       => IntervalType
      case "double precision" | "numeric" | "real" | "money" => FloatType
      case "text" | "character varying" | "character" | "name" | "unknown" => TextType
      case "boolean"                        => BooleanType
      case "json" | "jsonb"                 => JSONType
      case "bytea"                          => TextType
      case s if s.endsWith("[]")            => ArrayType(reverseMapType(s.dropRight(2)))
      case s if s.startsWith("_")           => ArrayType(reverseMapType(s.drop(1)))
      case _                                => TextType // fallback for unrecognized types (enums, domains, etc.)
    }

  val resultArrayFunctionStart: String = "to_json(ARRAY("
  val resultArrayFunctionEnd: String = "))"
  val rowSequenceFunctionStart: String = "json_build_array("
  val rowSequenceFunctionEnd: String = ")"
  val typeFunction: Option[String] = Some("pg_typeof(?)")
  val convertFunction: Option[String] = None
  val caseSensitive: Boolean = false
  val functionReturnType: Map[(String, Int), List[Datatype] => Datatype] =
    Map[(String, Int), List[Datatype] => Datatype](
      // Aggregate functions
      ("count", 1) -> (_ => IntegerType), // todo: this should really be 'BigintType'
      ("sum", 1) -> (_.head),
      ("min", 1) -> (_.head),
      ("max", 1) -> (_.head),
      ("avg", 1) -> (_ => FloatType),
      ("string_agg", 2) -> (_ => TextType),
      ("bool_and", 1) -> (_ => BooleanType),
      ("bool_or", 1) -> (_ => BooleanType),
      // String functions
      ("lower", 1) -> (_ => TextType),
      ("upper", 1) -> (_ => TextType),
      ("length", 1) -> (_ => IntegerType),
      ("trim", 1) -> (_ => TextType),
      ("concat", 2) -> (_ => TextType),
      ("concat", 3) -> (_ => TextType),
      ("concat", 4) -> (_ => TextType),
      ("replace", 3) -> (_ => TextType),
      ("substring", 2) -> (_ => TextType),
      ("substring", 3) -> (_ => TextType),
      ("left", 2) -> (_ => TextType),
      ("right", 2) -> (_ => TextType),
      // Null handling
      ("coalesce", 2) -> (_.head),
      ("coalesce", 3) -> (_.head),
      ("coalesce", 4) -> (_.head),
      ("nullif", 2) -> (_.head),
      // Date/time functions
      ("now", 0) -> (_ => TimestampType),
      ("date_trunc", 2) -> (_ => TimestampType),
      ("date_part", 2) -> (_ => FloatType),
      ("make_timestamp", 6) -> (_ => TimestampType),
      ("make_timestamptz", 6) -> (_ => TimestampType),
      ("make_timestamptz", 7) -> (_ => TimestampType),
      ("age", 1) -> (_ => IntervalType),
      ("age", 2) -> (_ => IntervalType),
      // Math functions
      ("abs", 1) -> (_.head),
      ("ceil", 1) -> (_.head),
      ("ceiling", 1) -> (_.head),
      ("floor", 1) -> (_.head),
      ("round", 1) -> (_.head),
      ("round", 2) -> (_.head),
      ("random", 0) -> (_ => FloatType),
      // Type conversion
      ("to_char", 2) -> (_ => TextType),
      // JSON functions
      ("jsonb_array_length", 1) -> (_ => IntegerType),
    )
  val builtinVariables: Map[String, Datatype] =
    Map("current_date" -> DateType, "current_timestamp" -> TimestampType, "current_time" -> TimeType)

}
